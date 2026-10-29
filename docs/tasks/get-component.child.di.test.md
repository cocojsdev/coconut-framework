# getComponent 实例化唯一子类时的依赖注入测试场景

> 声明：目前所有的测试用例都是 singleton 的，等完成所有的验证后，我再添加对 prototype 的测试用例并修改 md 文件。

## 测试范围

本文档描述通过 `getComponent` 实例化组件时，以下条件同时成立的依赖注入测试场景：

1. 请求的 IoC 组件存在唯一的已注册子类，容器最终实例化该子类。
2. 组件通过构造函数或 `autowired` 字段声明依赖。
3. 声明依赖或实际解析后的依赖中存在循环。

本文档只覆盖“会实例化唯一子类且存在依赖注入”的场景。实例化但不存在依赖注入，以及不存在子类、存在多个子类等其他 `getComponent` 场景，后续单独整理。

对应的单元测试文件规划为 `packages/coco-ioc-container/test/get-component.child.di.test.ts`。

## 符号约定

```text
A => B
```

表示请求 `A` 时，因为存在唯一子类 `B`，所以实际实例化 `B`。

```text
A -> B（autowired）
A -> B（构造函数）
```

表示 `A` 依赖 `B`，括号内为注入方式。

## 统一规则

1. 非自注入的纯 `autowired` 循环可以成功闭环。
2. 构造函数回边依赖的目标组件尚未完成构造函数阶段时，实例化失败；目标组件已完成构造函数、正在字段注入时，可以正常闭环。
3. 解析后指向实际类自身的 `autowired`，按照自注入规则处理。
4. 从实际子类向上，只连续读取已注册 IoC 组件父类的 `autowired` 字段；遇到未注册父类立即停止，字段按已收集的父类到子类处理。
5. 父类的构造函数依赖不继承，不参与实际子类的依赖分析。
6. 只处理实际子类自身声明的构造函数依赖。
7. 使用父类类型和实际子类类型指向同一个组件时，循环判断和实例身份必须一致。
8. `constructorInject` 装饰器在类定义前执行；构造函数参数引用当前类时，转换后的依赖为 `undefined`，不形成循环依赖。

## 一、父子类别名形成自循环

### 场景 1：子类通过构造函数依赖父类时，解析后按自身循环依赖处理

```text
Parent => Child
Child -> Parent（构造函数）
```

解析后：

```text
Child -> Child（构造函数）
```

预期：

-   实际实例化 `Child`。
-   构造函数依赖最终指向自身。
-   抛出循环依赖异常。
-   不缓存半初始化实例。
-   分别从 `Parent` 和 `Child` 开始实例化，结果一致。

### 场景 2：子类通过 autowired 依赖父类时，解析后按自身注入处理

```text
Parent => Child
Child -> Parent（autowired）
```

解析后：

```text
Child -> Child（autowired）
```

预期：

-   与直接 `autowired` 注入自身的行为一致。
-   输出自注入诊断。
-   对应字段设置为 `undefined`。
-   不能因为依赖声明使用父类类型而绕过自注入检查。

### 场景 3：子类构造函数的自身依赖在装饰器转换后为 undefined

```text
Parent => Child
Child -> undefined（构造函数）
```

`constructorInject` 装饰器在 `Child` 类定义前执行，此时 `Child` 还不能被作为装饰器参数引用。编译转换会将该依赖参数处理为 `undefined`。

预期：

-   实际实例化 `Child`。
-   构造函数接收到的 `child` 参数为 `undefined`。
-   不抛出循环依赖异常。
-   从 `Parent` 和 `Child` 获取到同一个 `Child` 单例实例。

### 场景 4：子类通过 autowired 直接依赖自身时，转换后赋值 undefined

```text
Parent => Child
Child -> Child（autowired）
```

`Child` 字段引用自身时，装饰器转换后的依赖为 `undefined`。`getComponent(Parent)` 实际得到 `Child`，其 `child` 字段为 `undefined`，且不会输出场景 2 的自注入诊断。

## 二、两个组件直接循环

基础结构：

```text
Parent => Child
Child -> B
B -> Parent
```

解析后：

```text
Child -> B
B -> Child
```

本节四个测试的回边均引用 `Parent`；没有 `B -> Child` 的测试。

### 场景 1：Child 通过构造函数依赖 B，B 通过构造函数依赖 Parent 时，抛出循环依赖异常

`Child -c-> B -c-> Parent` 解析为 `Child -c-> B -c-> Child`，抛出 `CO10013`；`Child`、`B` 均不进入单例缓存。

### 场景 2：Child 通过构造函数依赖 B，B 通过 autowired 依赖 Parent 时，抛出循环依赖异常

`Child -c-> B -a-> Parent` 解析回尚未完成构造的 `Child`，抛出 `CO10013`；`Child`、`B` 均不进入单例缓存。

### 场景 3：Child 通过 autowired 依赖 B，B 通过构造函数依赖 Parent 时，正常实例化并闭环

`Child -a-> B -c-> Parent` 解析回已完成构造的 `Child`；`B` 构造函数取得的 `Parent` 参数与入口 `child` 为同一实例，`Child`、`B` 均进入单例缓存。

### 场景 4：Child 与 B 均通过 autowired 依赖时，成功闭环

`Child -a-> B -a-> Parent` 解析后成功闭环，`child.b.parent === child`。

## 三、三个组件间接循环

基础结构：

```text
Parent => Child
Child -> B
B -> C
C -> Parent
```

解析后：

```text
Child -> B
B -> C
C -> Child
```

本节八个测试的回边均引用 `Parent`；没有 `C -> Child` 的测试。`-c->` 表示构造函数依赖，`-a->` 表示 `autowired` 字段依赖。

### 场景 1：Child、B、C 均通过构造函数依赖时，抛出循环依赖异常

`Child -c-> B -c-> C -c-> Parent` 抛出 `CO10013`；三个组件均不进入单例缓存。

### 场景 2：Child、B 通过构造函数依赖，C 通过 autowired 依赖时，抛出循环依赖异常

`Child -c-> B -c-> C -a-> Parent` 抛出 `CO10013`；三个组件均不进入单例缓存。

### 场景 3：Child 通过构造函数依赖，B 通过 autowired 依赖，C 通过构造函数依赖时，抛出循环依赖异常

`Child -c-> B -a-> C -c-> Parent` 抛出 `CO10013`；三个组件均不进入单例缓存。

### 场景 4：Child 通过构造函数依赖，B、C 通过 autowired 依赖时，抛出循环依赖异常

`Child -c-> B -a-> C -a-> Parent` 抛出 `CO10013`；三个组件均不进入单例缓存。

### 场景 5：Child 通过 autowired 依赖，B、C 通过构造函数依赖时，正常实例化并闭环

`Child -a-> B -c-> C -c-> Parent` 成功闭环；`C` 构造函数取得的 `Parent` 参数是入口 `child`，三个组件均进入单例缓存。

### 场景 6：Child 通过 autowired 依赖，B 通过构造函数依赖，C 通过 autowired 依赖时，正常实例化并闭环

`Child -a-> B -c-> C -a-> Parent` 成功闭环；`C.parent === child`，三个组件均进入单例缓存。

### 场景 7：Child、B 通过 autowired 依赖，C 通过构造函数依赖时，正常实例化并闭环

`Child -a-> B -a-> C -c-> Parent` 成功闭环；`C` 构造函数取得的 `Parent` 参数是入口 `child`，三个组件均进入单例缓存。

### 场景 8：Child、B、C 均通过 autowired 依赖时，正常实例化并闭环

`Child -a-> B -a-> C -a-> Parent` 成功闭环；`child.b.c.parent === child`，三个组件均进入单例缓存。

## 四、循环中多个节点都有唯一子类

基础结构：

```text
ParentA => ChildA
ParentB => ChildB

ChildA -> ParentB
ChildB -> ParentA
```

解析后：

```text
ChildA -> ChildB
ChildB -> ChildA
```

以下四组与测试文件中的四个嵌套 `describe` 对应；每组都从 `getComponent(ParentA)` 开始。

### 两边都引用父类

```text
ChildA -> ParentB
ChildB -> ParentA
```

#### ChildA、ChildB 均通过 autowired 依赖父类时，成功闭环

`childA.childB.childA === childA`。

#### ChildA 通过构造函数、ChildB 通过 autowired 依赖父类时，抛出循环依赖异常

抛出 `CO10013`；`ChildA`、`ChildB` 均未缓存。

#### ChildA 通过 autowired、ChildB 通过构造函数依赖父类时，成功闭环

`childA.childB.childA === childA`。

#### ChildA、ChildB 均通过构造函数依赖父类时，抛出循环依赖异常

抛出 `CO10013`；`ChildA`、`ChildB` 均未缓存。

### 第一边引用实际子类

```text
ChildA -> ChildB
ChildB -> ParentA
```

本组先声明 `ChildB`，再声明 `ChildA`，因此第一边可以引用到已声明的实际子类。

#### ChildA、ChildB 均通过 autowired 注入时，成功闭环

`childA.childB.childA === childA`。

#### ChildA 通过构造函数、ChildB 通过 autowired 注入时，抛出循环依赖异常

抛出 `CO10013`；`ChildA`、`ChildB` 均未缓存。

#### ChildA 通过 autowired、ChildB 通过构造函数注入时，成功闭环

`childA.childB.childA === childA`。

#### ChildA、ChildB 均通过构造函数注入时，抛出循环依赖异常

抛出 `CO10013`；`ChildA`、`ChildB` 均未缓存。

### 第二边引用实际子类

```text
ChildA -> ParentB
ChildB -> ChildA
```

本组先声明 `ChildA`，再声明 `ChildB`，因此第二边可以引用到已声明的实际子类。

#### ChildA、ChildB 均通过 autowired 注入时，成功闭环

`childA.childB.childA === childA`。

#### ChildA 通过构造函数、ChildB 通过 autowired 注入时，抛出循环依赖异常

抛出 `CO10013`；`ChildA`、`ChildB` 均未缓存。

#### ChildA 通过 autowired、ChildB 通过构造函数注入时，成功闭环

`childA.childB.childA === childA`。

#### ChildA、ChildB 均通过构造函数注入时，抛出循环依赖异常

抛出 `CO10013`；`ChildA`、`ChildB` 均未缓存。

### 两边都引用实际子类

```text
ChildA -> ChildB
ChildB -> ChildA
```

本组先声明 `ChildA`，再声明 `ChildB`。`ChildA` 引用尚未声明的 `ChildB` 时，依赖为 `undefined`，因此不会创建 `ChildB` 或形成循环。以下四个测试都断言 `childA.childB === undefined`、`ChildA` 已缓存而 `ChildB` 未实例化。

#### ChildA、ChildB 均通过 autowired 注入时，ChildA 对后声明 ChildB 的依赖为 undefined

`ChildA` 的字段依赖为 `undefined`。

#### ChildA 通过构造函数、ChildB 通过 autowired 注入时，ChildA 对后声明 ChildB 的依赖为 undefined

`ChildA` 的构造函数参数为 `undefined`。

#### ChildA 通过 autowired、ChildB 通过构造函数注入时，ChildA 对后声明 ChildB 的依赖为 undefined

`ChildA` 的字段依赖为 `undefined`。

#### ChildA、ChildB 均通过构造函数注入时，ChildA 对后声明 ChildB 的依赖为 undefined

`ChildA` 的构造函数参数为 `undefined`。

## 五、循环由唯一子类引入

父类自身没有依赖：

```text
Parent 没有依赖
Parent => Child
```

以下两组与测试文件中的两个嵌套 `describe` 对应。每个测试都先声明 `Parent`、`B`，再声明 `Child`，并从 `getComponent(Parent)` 开始。

### 回边引用 Parent

```text
Child -> B
B -> Parent
```

`Parent` 解析为唯一子类 `Child`，实际依赖图因此形成回边。

#### Child、B 均通过 autowired 注入时，成功闭环

`child.b.parent === child`。

#### Child 通过构造函数、B 通过 autowired 注入时，抛出循环依赖异常

抛出 `CO10013`；`Child`、`B` 均未缓存。

#### Child 通过 autowired、B 通过构造函数注入时，成功闭环

`child.b.parent === child`。

#### Child、B 均通过构造函数注入时，抛出循环依赖异常

抛出 `CO10013`；`Child`、`B` 均未缓存。

### 回边直接引用 Child

```text
Child -> B
B -> Child
```

声明 `B` 时，`Child` 尚未声明，因此 `B` 的字段或构造函数依赖为 `undefined`。下面四个测试都正常创建 `Child` 和 `B`，且 `child.b.child === undefined`；它们不是与上一组相同的闭环或循环异常。

#### Child、B 均通过 autowired 注入时，B 对后声明 Child 的依赖为 undefined

`B` 的字段依赖为 `undefined`。

#### Child 通过构造函数、B 通过 autowired 注入时，B 对后声明 Child 的依赖为 undefined

`B` 的字段依赖为 `undefined`。

#### Child 通过 autowired、B 通过构造函数注入时，B 对后声明 Child 的依赖为 undefined

`B` 的构造函数参数为 `undefined`。

#### Child、B 均通过构造函数注入时，B 对后声明 Child 的依赖为 undefined

`B` 的构造函数参数为 `undefined`。

## 六、子类替换后父类依赖的处理

本组使用以下继承规则：

-   只有沿实际子类向上连续注册为 IoC 组件的父类，其 `autowired` 字段才应用于实际子类；遇到未注册父类即停止。
-   父类构造函数依赖不继承。
-   实际子类自己的构造函数依赖正常处理。

以下每个场景与 `get-component.child.di.test.ts` 同名 `describe` 下的一个 `test` 一一对应。

### 父类字段参与注入，但 B 引用尚未声明的 Parent 时得到 undefined

```text
B -> Parent（autowired）
Parent => Child
Parent -> B（autowired）
```

声明顺序为 `B -> Parent -> Child`。`Parent.b` 能取得已声明的 `B`，但 `B.parent` 在装饰器转换时引用尚未声明的 `Parent`，依赖值为 `undefined`：

```text
Child -> B（继承自 Parent）
B -> undefined（B 引用 Parent 时，Parent 尚未声明）
```

-   实际创建 `Child`，并将 `B` 注入继承自 `Parent` 的字段。
-   `child.b.parent === undefined`，不形成循环。

```ts
expect(child).toBeInstanceOf(Child);
expect(child.b).toBeInstanceOf(B);
expect(child.b.parent).toBe(undefined);
```

若先声明 `Parent`，则 `Parent` 引用 `B` 时，`B` 尚未声明。要验证原本设想的纯字段闭环，需要另行支持延迟解析这类引用；本次测试不覆盖该能力。

### B 的构造函数引用尚未声明的 Parent 时得到 undefined

```text
B -> Parent（构造函数）
Parent => Child
Parent -> B（autowired）
```

声明顺序仍为 `B -> Parent -> Child`。声明 `B` 时，构造函数参数引用的 `Parent` 尚未声明，实际处理为：

```text
Child -> B（继承自 Parent 的 autowired）
B -> undefined（构造函数参数引用的 Parent 尚未声明）
```

-   实际创建 `Child`，并将 `B` 注入继承自 `Parent` 的字段。
-   `B` 的构造函数收到 `undefined`，即 `child.b.parent === undefined`，不形成循环。

### 已注册父类和子类的 autowired 字段按继承顺序注入

```text
Parent => Child
Parent -> A（autowired）
Child -> B（autowired）
```

-   `Parent` 和 `Child` 都已注册；`A`、`B` 在它们之前声明。
-   `getComponent(Parent)` 实际创建 `Child`，先注入 `Parent.a`，再注入 `Child.b`。
-   在 `application.start()` 后清空构造顺序记录，请求组件时 `A`、`B` 的创建顺序为 `['A', 'B']`。
-   元数据仓库中 `Parent` 自有的 `@autowired` 字段为 `['a']`，`Child` 自有字段为 `['b']`。

### 继承的 autowired 字段使用父类自己的 qualifier

`Service` 有两个已注册子类 `ServiceA` 和 `ServiceB`：

```text
Parent => Child
Parent.service -> Service（autowired，qualifier: ServiceB）
```

-   `Parent.service` 上的 `@qualifier('ServiceB')` 与父类的 `@autowired` 一起继承到 `Child`。
-   `getComponent(Parent)` 返回 `Child`，`child.service` 是 `ServiceB` 实例。

### 遇到未注册中间父类后，不注入它和更上层父类的字段

```text
Base（已注册） -> Middle（未注册） -> Child（已注册）
Base.a -> A（autowired）
Middle.b -> B（autowired）
Child.c -> C（autowired）
```

-   `getComponent(Base)` 仍可因唯一已注册后代得到 `Child`。
-   字段收集在 `Middle` 处停止；`child.a`、`child.b` 均为 `undefined`，`child.c` 是 `C` 实例。

### 三层均注册时通过 qualifier 选择子类并注入三层字段

```text
Base（已注册） -> Middle（已注册） -> Child（已注册）
Base.a -> A（autowired）
Middle.b -> B（autowired）
Child.c -> C（autowired）
```

-   `Base` 有 `Middle`、`Child` 两个已注册后代，因此用 `getComponent(Base, { qualifier: 'Child' })` 明确选择 `Child`。
-   `child.a`、`child.b`、`child.c` 分别是 `A`、`B`、`C` 实例。

### 未注册祖先之前的已注册父类字段仍会注入

```text
Base（未注册） -> Middle（已注册） -> Child（已注册）
Base.a -> A（autowired）
Middle.b -> B（autowired）
Child.c -> C（autowired）
```

-   `getComponent(Middle)` 实际创建 `Child`；字段收集在 `Base` 处停止。
-   `child.a === undefined`，`child.b`、`child.c` 分别是 `B`、`C` 实例。

### 子类同名 autowired 字段覆盖父类字段和 qualifier

```text
Parent => Child
Parent.service -> Service（autowired，qualifier: ServiceA）
Child.service -> Service（autowired，qualifier: ServiceB）
```

-   `Parent`、`Child` 同名的 `service` 字段以 `Child` 的声明和限定符为准。
-   `getComponent(Parent)` 得到的 `child.service` 是 `ServiceB` 实例，而不是 `ServiceA`。

### 父类有构造函数依赖而子类无构造函数时，不继承父类依赖

```text
Parent => Child
Parent -> A（构造函数）
```

-   `Child` 未显式定义构造函数，默认构造函数会把容器传入的参数继续传给 `Parent`。
-   在 `application.start()` 后重置 `A` 的创建计数；`getComponent(Parent)` 返回 `Child`，其 `a === undefined`，且 `A` 未被创建。这验证容器没有把 `Parent` 的构造函数依赖传给 `Child`。

### 子类自己的构造函数依赖形成回边时，仍抛出循环依赖异常

```text
Parent => Child
Parent -> X（构造函数）
Child -> B（构造函数）
B -> Parent（autowired）
```

-   `Child` 的构造函数先请求 `B`，此时 `Child` 尚未完成构造；`B.parent` 再请求 `Parent` 会解析回 `Child`。
-   抛出 `CO10013` 循环依赖异常；父类构造函数的 `X` 依赖不继承，`X` 未被创建。
