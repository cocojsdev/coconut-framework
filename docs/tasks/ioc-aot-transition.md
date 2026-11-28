# IoC 元数据 AOT 过渡总结

## 变更记录

| 时间 | 变更原因 | commit id |
| --- | --- | --- |
| 2026-11-23 | 初始版本 | `ad4aec5` |
| 2026-11-24 | 用 `metadataFor` 装饰器表达式关联占位元数据类，替换 `decorateSelf` | `e610f80` |

> 状态：代码改造和验证均已完成。JIT 模式及运行时元数据收集路径已移除，应用、框架核心包、第三方库和 Jest 统一使用 AOT。
>
> 联合类型注入等后续能力单独跟踪，不属于本次过渡的未完成项。

## 目标与结果

旧实现通过 `context.addInitializer` 收集字段、方法和 getter 的装饰器参数，`Application.start()` 为触发初始化器会额外执行一次 `new Cls()`。这会提前运行用户构造函数和字段初始化器，产生副作用并限制构造函数参数的使用。

改造后，装饰器信息在构建期转换为普通注册代码：

- `Application.start()` 不再为了收集元数据实例化业务类。
- 业务组件只在 `getComponent()` 或 `boot` 初始化时按正常生命周期实例化。
- 编译产物不包含 Coconut 装饰器，也不需要 Babel 装饰器插件。
- 内置、自定义和第三方 `createDecoratorExp` 装饰器使用同一套机制。

## 最终实现

### 编译期转换

`coco-compiler` 继续使用单文件 `ts.transpileModule`，不引入 TypeChecker。AOT transformer 负责：

- 提取 class、field、method、getter 上的装饰器，删除装饰器节点。
- 在原作用域追加 `registerComponent`，因此测试中的局部类也可以注册。
- 使用 `<装饰器标识符>.$$metadataClass` 引用元数据类，不维护装饰器名称映射表。
- 原样保留装饰器参数表达式，在模块执行注册代码时求值，不做静态 JSON 约束。
- 保持与运行时装饰器一致的从下往上注册顺序。
- 识别 `@metadataFor(X)`，只生成 `bindPlaceholderMetadataClass(X, MetadataClass)` 调用，不产生注册参数；元数据类自身的常规装饰器仍生成 `registerComponent`，两者一一对应。
- 从字段类型、工厂方法返回类型和构造函数参数类型补全依赖，并修正相关 import 和 `$$id`。

简化产物如下：

```ts
registerComponent(Button, [
    {
        metadataKind: 'class',
        metadataClass: component.$$metadataClass,
        metadataParam: undefined,
        isPlaceholderDecoratorExp: component.$$isPlaceholderDecoratorExp,
    },
    {
        metadataKind: 'field',
        metadataClass: autowired.$$metadataClass,
        metadataParam: Api,
        isPlaceholderDecoratorExp: autowired.$$isPlaceholderDecoratorExp,
        field: 'api',
    },
]);
```

### 注册与启动

`user-decorator-params.ts` 定义 `UserDecoratorParams` 和 globalThis 注册表。模块加载时，`registerComponent` 保存原始参数。

`Application.start()` 调用 `initDecoratorParamModule()`：

1. 读取 `userDecoratorParams`。
2. 合并占位装饰器的选项关联。
3. 由 `createRuntimeDecoratorParams` 替换占位元数据类并校验参数。
4. 清空已消费的注册表，返回 `runtimeDecoratorParams`。
5. 继续使用现有 `initMetadataModule` 初始化元数据仓库和组件定义。

`RuntimeDecoratorParams` 不再包含 `isPlaceholderDecoratorExp`，其 `metadataClass` 均为真实元数据类。

### 占位装饰器

`createDecoratorExp` 同时承担普通装饰器和占位装饰器的创建，不再提供 `createPlaceholderDecoratorExp`：

```ts
// 直接绑定元数据类
const service = createDecoratorExp(ServiceMetadata, option?);

// 省略元数据类，创建占位装饰器；选项对象可以直接作为唯一参数
const target = createDecoratorExp<Type[]>();
const log = createDecoratorExp({ componentPostConstruct });
```

普通装饰器返回 `DecoratorExp`，必定带有 `$$metadataClass` 和 `$$isPlaceholderDecoratorExp`；占位装饰器返回 `PlaceholderDecoratorExp`，额外带有 `$$placeholderMetadataClass`。

占位装饰器需要关联真实元数据类时，在元数据类上同时添加 `@metadataFor(X)` 和常规装饰器：

```ts
@metadataFor(target)
@target([Type.Class])
class Target extends Metadata {}
```

AOT 对 `@metadataFor(X)` 只生成 `bindPlaceholderMetadataClass(X, MetadataClass)` 调用，对 `@target(...)` 生成常规 `registerComponent` 注册参数，两者一一对应。

最终行为：

- `bindPlaceholderMetadataClass` 只记录“占位类 → 真实元数据类”的关联，不修改 `X.$$metadataClass`。
- 集合 A 中占位装饰器始终保存占位类，因此绑定与注册顺序无关。
- 启动时根据关联生成集合 B；已使用但未绑定的占位装饰器报 `CO10021`。
- 创建后未使用且未绑定的占位装饰器在开发环境输出 `CO10020` 警告。

### 实例初始化

`classDecoratorModifyPrototype` 的原型修改方式已由 `componentPostConstruct` 替代。组件实例化后，容器读取装饰器选项并执行该钩子；`@view` 的 updater 也在此阶段初始化。

运行时装饰器入口仅保留原有形状。未被 AOT 编译的 `doCreateDecoratorExp` 或 `metadataFor` 如果实际执行，会直接提示先使用 `@cocojs/compiler` 编译。

## 构建与测试接入

- Webpack loader、Rollup 应用/第三方库插件、框架核心 bundle 和 Jest transform 统一调用 AOT transformer。
- `DecoratorMode`、JIT transformer 及 JIT 专用装饰器模块已删除。
- 根项目、Webpack、Rollup 和 Jest 均不再使用 `@babel/plugin-proposal-decorators`。
- globalThis 注册表和装饰器选项表保证 `jest.resetModules()` 后注册方与运行时读取到同一份数据。
- AOT 保留前向引用，相关测试从“依赖被转换为 `undefined`”调整为运行时 `CO10013` 循环依赖诊断。

## 当前边界

- 仍是单文件 AST 转换，不区分接口和运行时类，不展开 type alias 或跨文件枚举。
- 装饰器参数保持运行时表达式，不在构建期执行。
- 构造函数联合类型的自动注入语义尚未实现，见 `docs/tasks/todo.compiler-union-types.md`。
- 非 `createDecoratorExp` 创建的装饰器没有 `$$metadataClass`，启动时会给出错误。
- `@metadataFor(X)` 的参数必须直接写成装饰器表达式标识符或属性访问，不支持其他表达式；成员上使用 `metadataFor` 会报错。
- 元数据类自身的实例化仍由现有元数据模块负责；本次只消除业务类的额外实例化。

## 主要文件

| 文件 | 职责 |
|---|---|
| `packages/coco-compiler/src/aot-transformer.ts` | AOT 转换、注册代码及占位绑定代码生成 |
| `packages/coco-compiler/src/util.ts` | 纯 AST 工具函数 |
| `packages/coco-ioc-container/src/create-decorator-exp/user-decorator-params.ts` | `UserDecoratorParams`、全局注册表和 `registerComponent` |
| `packages/coco-ioc-container/src/create-decorator-exp/runtime-decorator-params.ts` | `RuntimeDecoratorParams`、占位替换和运行时校验 |
| `packages/coco-ioc-container/src/create-decorator-exp/create-decorator-exp-options.ts` | 装饰器选项和占位类关联 |
| `packages/coco-ioc-container/src/decorator/metadata-for.ts` | `metadataFor` 装饰器表达式；未被 AOT 编译时直接报错 |
| `packages/coco-ioc-container/src/create-decorator-exp/workflow.ts` | 启动时初始化装饰器参数并清理注册表 |
| `packages/coco-ioc-container/src/application/application.ts` | 消费运行时参数并启动容器 |
| `scripts/jest/transform.js` | Jest 的 AOT + Babel 转换链 |

## 验证结果

已通过：

- `pnpm run build:test`
- `pnpm run test:coconut`：46 个套件，555 个测试通过
- `pnpm run test:tools`：8 个套件，29 个测试通过
- `pnpm run test:react`：12 个套件，485 个测试通过
- `pnpm run playwright`：Node.js 22 环境下全部通过
- `pnpm run build`
- `git diff --check`

## 后续工作

- 按 `todo.compiler-union-types.md` 设计并实现联合类型依赖处理。
- 如确有需要，再评估升级为完整 `ts.Program` + TypeChecker，以支持接口校验、type alias 展开和更精确的诊断。
