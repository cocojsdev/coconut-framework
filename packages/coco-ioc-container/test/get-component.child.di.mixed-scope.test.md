# getComponent 实例化唯一子类时的依赖注入测试场景：混合 scope

> 状态：测试用例设计，尚未实现对应的 TypeScript 测试；本文列出目标预期，不表示当前运行时已全部支持。

## 测试范围与公共准备

本文独立定义唯一子类替换、构造函数注入、字段注入、声明顺序、父类字段继承、实例身份及失败恢复的背景与预期。对应测试文件规划为 `packages/coco-ioc-container/test/get-component.child.di.mixed-scope.test.ts`。

-   `Parent => Child` 表示请求 Parent 后解析到其唯一已注册后代 Child；继承结构中存在多个已注册后代时，示例明确提供 qualifier。
-   `S` 表示 `@scope(SCOPE.Singleton)`，`P` 表示 `@scope(SCOPE.Prototype)`；`-c->` 为构造函数注入，`-a->` 为 `autowired` 字段注入。实例下标区分对象身份。
-   每段代码独立声明类，按示例从上到下执行；使用 `@cocojs/mvc` 导出的 Application、component、autowired、qualifier、scope、SCOPE。构造依赖保存到属性，便于验证对象关系。
-   每个独立入口使用全新的 Application，注册 MVC API 后声明业务类，再调用 `application.start()`；确认本用例业务单例尚未缓存，清空业务类的构造、init、start 计数。只有明确列出连续操作的场景才复用 Application。
-   计数以实际业务类实例为单位，父类构造函数随 `super()` 执行不计为额外父类实例；需要计数时添加记录代码，保持原有构造函数声明、字段顺序及依赖不变。无显式构造函数的子类可在父类构造函数中按 `this.constructor` 记录身份，不能为了计数给子类补写构造函数。构造次数表示实际执行了构造函数体的次数；构造依赖解析失败时，该类构造次数可为 0。
-   断言缓存时只统计示例业务类；框架元数据对象不计入。请求组件 id 时通过 `application.iocComponentDefinition.getDefinition(Parent).id` 取得注册 id。
-   每个测试结束销毁 Application、清理 MVC API 与模块缓存，并恢复 console spy；用例不得依赖其他测试预热。
-   示例中自身或前向引用变为 `undefined` 的断言描述现有编译链行为；改为编译错误或引入延迟解析后，需要更新这些特定用例。

## 统一规则

1. 先解析唯一后代、qualifier 和组件 id，再按实际组件定义判断 scope 与创建身份。
2. 多例在构造依赖解析、字段注入和 init 期间再次递归请求同一实际目标，抛出 `CO10013`；不得复用早期多例或继续创建第二个多例绕过循环。创建结束后再请求或从另一个非递归分支请求，应创建新实例。
3. 单例优先复用已有缓存或当前批次中已完成构造的实例；重新请求尚未完成构造的单例，抛出 `CO10013`。返回缓存单例时不重新注入其持有的多例。
4. 成功批次每个新建实例执行一次 init、start；失败批次不执行 start、不提交本次新增业务单例，之前成功缓存的单例保留。异常后的创建标记必须清理；不要求撤销用户构造或 init 的外部副作用。
5. 多例字段通过父类别名解析为自身时，按创建重入报 `CO10013`；单例字段解析为自身时输出 `CO10012`，字段设为 `undefined`。装饰器实际收到 `undefined` 时，构造参数或字段注入 `undefined`，不递归解析该依赖。
6. 字段只沿实际子类向上连续收集已注册父类，遇到未注册父类停止；按父类到子类注入，子类同名字段连同 qualifier 覆盖父类声明。父类构造依赖不继承，只解析实际子类自身的构造依赖。
7. `CO10013` 的错误文本包含“实例化组件失败，存在循环依赖”及本用例的完整路径，路径用 c/a 标注注入方式，用 `Child{Parent}` 标注父类型解析到子类。普通依赖立即解析，没有隐式 Provider、Lazy 或代理。

## 一、父子类别名与自身引用

本模块每个代码示例独立声明 Parent、Child；检查实际子类的 scope，分别区分真实自循环与声明求值产生的 undefined。

### Parent(S) / Child(P)：场景 1：构造函数引用 Parent

**背景**：Parent 显式为 S，Child 显式为 P；Child 通过 构造参数声明 Parent 依赖。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    parent: Parent;

    constructor(parent: Parent) {
        super();
        this.parent = parent;
    }
}
```

**过程**：

1. 分别建立两个全新 Application，独立从 Parent 和 Child 请求。
2. 请求解析到 Child；先等待构造依赖，Parent 依赖再次解析到同一创建目标 Child。

**结果**：

-   两个入口均抛 CO10013；从 Parent 的路径为 `Child{Parent} -c-> Child{Parent}`，从 Child 的路径为 `Child -c-> Child{Parent}`。
-   每次请求 Child 构造次数为 0，init、start 均为 0；Child 不入单例缓存；不创建第二个 Child。
-   不输出字段自注入诊断 CO10012。

### Parent(S) / Child(P)：场景 2：字段引用 Parent

**背景**：Parent 显式为 S，Child 显式为 P；Child 通过 autowired 字段声明 Parent 依赖。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    parent: Parent;
}
```

**过程**：

1. 分别建立两个全新 Application，独立从 Parent 和 Child 请求。
2. 请求解析到 Child；先完成 Child 构造，再处理 parent 字段，Parent 依赖再次解析到同一创建目标 Child。

**结果**：

-   两个入口均抛 CO10013；从 Parent 的路径为 `Child{Parent} -a-> Child{Parent}`，从 Child 的路径为 `Child -a-> Child{Parent}`。
-   每次请求 Child 构造次数为 1，init、start 均为 0；Child 不入单例缓存；不创建第二个 Child。
-   多例字段重入不输出 CO10012。

### Parent(S) / Child(P)：场景 3：构造函数引用 Child

**背景**：Parent 显式为 S，Child 显式为 P；Child 通过 构造参数声明 Child 依赖。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    child: Child;

    constructor(child: Child) {
        super();
        this.child = child;
    }
}
```

**过程**：

1. 在同一 Application 依次请求 Parent、Child、Parent 的注册 id。
2. 类声明阶段的 Child 自身引用使装饰器收到 undefined；构造参数直接取得 undefined，不递归解析 Child。

**结果**：

-   三个请求均成功，返回对象的 `child` 属性均为 undefined；不抛 CO10013，也不输出 CO10012。
-   三个 Child 全部不同，构造、init、start 各累计三次，Child 不入单例缓存。
-   保留源码真实转换结果，不通过手工替换元数据伪造自循环。

### Parent(S) / Child(P)：场景 4：字段引用 Child

**背景**：Parent 显式为 S，Child 显式为 P；Child 通过 autowired 字段声明 Child 依赖。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    child: Child;
}
```

**过程**：

1. 在同一 Application 依次请求 Parent、Child、Parent 的注册 id。
2. 类声明阶段的 Child 自身引用使装饰器收到 undefined；字段直接取得 undefined，不递归解析 Child。

**结果**：

-   三个请求均成功，返回对象的 `child` 属性均为 undefined；不抛 CO10013，也不输出 CO10012。
-   三个 Child 全部不同，构造、init、start 各累计三次，Child 不入单例缓存。
-   保留源码真实转换结果，不通过手工替换元数据伪造自循环。

### Parent(P) / Child(S)：场景 1：构造函数引用 Parent

**背景**：Parent 显式为 P，Child 显式为 S；Child 通过 构造参数声明 Parent 依赖。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    parent: Parent;

    constructor(parent: Parent) {
        super();
        this.parent = parent;
    }
}
```

**过程**：

1. 分别建立两个全新 Application，独立从 Parent 和 Child 请求。
2. 请求解析到 Child；先等待构造依赖，Parent 依赖再次解析到同一创建目标 Child。

**结果**：

-   两个入口均抛 CO10013；从 Parent 的路径为 `Child{Parent} -c-> Child{Parent}`，从 Child 的路径为 `Child -c-> Child{Parent}`。
-   每次请求 Child 构造次数为 0，init、start 均为 0；Child 不入单例缓存；不创建第二个 Child。
-   失败后不得缓存未完成构造的 Child。

### Parent(P) / Child(S)：场景 2：字段引用 Parent

**背景**：Parent 显式为 P，Child 显式为 S；Child 通过 autowired 字段声明 Parent 依赖。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    parent: Parent;
}
```

**过程**：

1. 在同一 Application 依次请求 Parent、Child、Parent 的注册 id。
2. 第一次创建 Child 后，parent 字段的 Parent 解析为自身；输出自注入诊断，将字段设置为 undefined，再完成生命周期。

**结果**：

-   三个请求返回同一个 Child，`result.parent === undefined`。
-   CO10012 在第一次字段注入时输出一次；Child 构造、init、start 各一次；业务缓存只包含 Child。

### Parent(P) / Child(S)：场景 3：构造函数引用 Child

**背景**：Parent 显式为 P，Child 显式为 S；Child 通过 构造参数声明 Child 依赖。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    child: Child;

    constructor(child: Child) {
        super();
        this.child = child;
    }
}
```

**过程**：

1. 在同一 Application 依次请求 Parent、Child、Parent 的注册 id。
2. 类声明阶段的 Child 自身引用使装饰器收到 undefined；构造参数直接取得 undefined，不递归解析 Child。

**结果**：

-   三个请求均成功，返回对象的 `child` 属性均为 undefined；不抛 CO10013，也不输出 CO10012。
-   三个请求返回同一个 Child，构造、init、start 各累计一次；业务单例缓存只包含 Child。
-   保留源码真实转换结果，不通过手工替换元数据伪造自循环。

### Parent(P) / Child(S)：场景 4：字段引用 Child

**背景**：Parent 显式为 P，Child 显式为 S；Child 通过 autowired 字段声明 Child 依赖。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    child: Child;
}
```

**过程**：

1. 在同一 Application 依次请求 Parent、Child、Parent 的注册 id。
2. 类声明阶段的 Child 自身引用使装饰器收到 undefined；字段直接取得 undefined，不递归解析 Child。

**结果**：

-   三个请求均成功，返回对象的 `child` 属性均为 undefined；不抛 CO10013，也不输出 CO10012。
-   三个请求返回同一个 Child，构造、init、start 各累计一次；业务单例缓存只包含 Child。
-   保留源码真实转换结果，不通过手工替换元数据伪造自循环。

## 二、两个组件直接循环

本模块的 Parent 无自有依赖，Child 继承 Parent；Parent、B、Child 按代码顺序声明，使所有注入目标在装饰器求值时都已定义。每个组合包含独立的请求入口测试。

### M2-01：Child(S) / B(P)，cc

**背景**：Child(S) -c-> B；B(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M2-02：Child(S) / B(P)，ca

**背景**：Child(S) -c-> B；B(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M2-03：Child(S) / B(P)，ac

**背景**：Child(S) -a-> B；B(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M2-04：Child(S) / B(P)，aa

**背景**：Child(S) -a-> B；B(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M2-05：Child(P) / B(S)，cc

**背景**：Child(P) -c-> B；B(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M2-06：Child(P) / B(S)，ca

**背景**：Child(P) -c-> B；B(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M2-07：Child(P) / B(S)，ac

**背景**：Child(P) -a-> B；B(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M2-08：Child(P) / B(S)，aa

**背景**：Child(P) -a-> B；B(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；Child 完成构造，再注入字段；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

## 三、三个组件间接循环

本模块的 Parent 无自有依赖，Child 继承 Parent；Parent、C、B、Child 按代码顺序声明，使所有注入目标在装饰器求值时都已定义。每个组合包含独立的请求入口测试。

### M3-01：Child(S) / B(S) / C(P)，ccc

**背景**：Child(S) -c-> B；B(S) -c-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-02：Child(S) / B(S) / C(P)，cca

**背景**：Child(S) -c-> B；B(S) -c-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -c-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-03：Child(S) / B(S) / C(P)，cac

**背景**：Child(S) -c-> B；B(S) -a-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-04：Child(S) / B(S) / C(P)，caa

**背景**：Child(S) -c-> B；B(S) -a-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -c-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-05：Child(S) / B(S) / C(P)，acc

**背景**：Child(S) -a-> B；B(S) -c-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-06：Child(S) / B(S) / C(P)，aca

**背景**：Child(S) -a-> B；B(S) -c-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -a-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-07：Child(S) / B(S) / C(P)，aac

**背景**：Child(S) -a-> B；B(S) -a-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-08：Child(S) / B(S) / C(P)，aaa

**背景**：Child(S) -a-> B；B(S) -a-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 完成构造，再注入字段；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -a-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-09：Child(S) / B(P) / C(S)，ccc

**背景**：Child(S) -c-> B；B(P) -c-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-10：Child(S) / B(P) / C(S)，cca

**背景**：Child(S) -c-> B；B(P) -c-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-11：Child(S) / B(P) / C(S)，cac

**背景**：Child(S) -c-> B；B(P) -a-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-12：Child(S) / B(P) / C(S)，caa

**背景**：Child(S) -c-> B；B(P) -a-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-13：Child(S) / B(P) / C(S)，acc

**背景**：Child(S) -a-> B；B(P) -c-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-14：Child(S) / B(P) / C(S)，aca

**背景**：Child(S) -a-> B；B(P) -c-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-15：Child(S) / B(P) / C(S)，aac

**背景**：Child(S) -a-> B；B(P) -a-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-16：Child(S) / B(P) / C(S)，aaa

**背景**：Child(S) -a-> B；B(P) -a-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 完成构造，再注入字段；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child、C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-17：Child(S) / B(P) / C(P)，ccc

**背景**：Child(S) -c-> B；B(P) -c-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-18：Child(S) / B(P) / C(P)，cca

**背景**：Child(S) -c-> B；B(P) -c-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -c-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-19：Child(S) / B(P) / C(P)，cac

**背景**：Child(S) -c-> B；B(P) -a-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-20：Child(S) / B(P) / C(P)，caa

**背景**：Child(S) -c-> B；B(P) -a-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -c-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-21：Child(S) / B(P) / C(P)，acc

**背景**：Child(S) -a-> B；B(P) -c-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-22：Child(S) / B(P) / C(P)，aca

**背景**：Child(S) -a-> B；B(P) -c-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -a-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-23：Child(S) / B(P) / C(P)，aac

**背景**：Child(S) -a-> B；B(P) -a-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-24：Child(S) / B(P) / C(P)，aaa

**背景**：Child(S) -a-> B；B(P) -a-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.c.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -a-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-25：Child(P) / B(S) / C(S)，ccc

**背景**：Child(P) -c-> B；B(S) -c-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-26：Child(P) / B(S) / C(S)，cca

**背景**：Child(P) -c-> B；B(S) -c-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B、C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-27：Child(P) / B(S) / C(S)，cac

**背景**：Child(P) -c-> B；B(S) -a-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B、C。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-28：Child(P) / B(S) / C(S)，caa

**背景**：Child(P) -c-> B；B(S) -a-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B、C。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B、C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-29：Child(P) / B(S) / C(S)，acc

**背景**：Child(P) -a-> B；B(S) -c-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-30：Child(P) / B(S) / C(S)，aca

**背景**：Child(P) -a-> B；B(S) -c-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B、C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-31：Child(P) / B(S) / C(S)，aac

**背景**：Child(P) -a-> B；B(S) -a-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B、C。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-32：Child(P) / B(S) / C(S)，aaa

**背景**：Child(P) -a-> B；B(S) -a-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 完成构造，再注入字段；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B、C。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 完成构造，再注入字段；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B、C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-33：Child(P) / B(S) / C(P)，ccc

**背景**：Child(P) -c-> B；B(S) -c-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-34：Child(P) / B(S) / C(P)，cca

**背景**：Child(P) -c-> B；B(S) -c-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -c-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-35：Child(P) / B(S) / C(P)，cac

**背景**：Child(P) -c-> B；B(S) -a-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-36：Child(P) / B(S) / C(P)，caa

**背景**：Child(P) -c-> B；B(S) -a-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -c-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-37：Child(P) / B(S) / C(P)，acc

**背景**：Child(P) -a-> B；B(S) -c-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-38：Child(P) / B(S) / C(P)，aca

**背景**：Child(P) -a-> B；B(S) -c-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -a-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-39：Child(P) / B(S) / C(P)，aac

**背景**：Child(P) -a-> B；B(S) -a-> C；C(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-40：Child(P) / B(S) / C(P)，aaa

**背景**：Child(P) -a-> B；B(S) -a-> C；C(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 完成构造，再注入字段；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.c.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 C → C，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -a-> Child{Parent} -a-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-41：Child(P) / B(P) / C(S)，ccc

**背景**：Child(P) -c-> B；B(P) -c-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-42：Child(P) / B(P) / C(S)，cca

**背景**：Child(P) -c-> B；B(P) -c-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 C，尚未执行构造函数体；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-43：Child(P) / B(P) / C(S)，cac

**背景**：Child(P) -c-> B；B(P) -a-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -c-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-44：Child(P) / B(P) / C(S)，caa

**背景**：Child(P) -c-> B；B(P) -a-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-45：Child(P) / B(P) / C(S)，acc

**背景**：Child(P) -a-> B；B(P) -c-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -c-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -c-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-46：Child(P) / B(P) / C(S)，aca

**背景**：Child(P) -a-> B；B(P) -c-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    c: C;

    constructor(c: C) {
        this.c = c;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -c-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 C，尚未执行构造函数体；C 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> C -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 等待构造依赖 C，尚未执行构造函数体；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

### M3-47：Child(P) / B(P) / C(S)，aac

**背景**：Child(P) -a-> B；B(P) -a-> C；C(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -a-> C -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 C → C，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `C -c-> Child{Parent} -a-> B -a-> C`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### M3-48：Child(P) / B(P) / C(S)，aaa

**背景**：Child(P) -a-> B；B(P) -a-> C；C(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class C {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    c: C;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；C 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -a-> C -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；C 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> C -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1、C=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 C 请求

**过程**：调用 `application.getComponent(C)`；C 完成构造，再注入字段；Child 完成构造，再注入字段；B 完成构造，再注入字段；回到已完成构造的 C(S)，取得本批次早期实例。

**结果**：

-   成功返回 C；`result.parent.b.c === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1、C=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 C。
-   再次通过 C 获取时返回原来的 C，其持有的多例身份不变，所有构造与生命周期计数不增加。

## 四、循环中多个节点都有唯一子类

本模块中 ChildA 继承 ParentA，ChildB 继承 ParentB；每对父子类显式声明各自 scope。字段名固定为 childB、childA，构造注入也保存到这两个属性。每组示例包含完整声明顺序。

### 组 1：ChildA 依赖 ParentB，ChildB 依赖 ParentA

#### ChildA(S) / ChildB(P)，aa

**背景**：ChildA(S) -a-> ParentB；ChildB(P) -a-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ParentB;
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ParentA;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ParentA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ChildA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -a-> ChildA{ParentA} -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -a-> ChildA{ParentA} -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(S) / ChildB(P)，ca

**背景**：ChildA(S) -c-> ParentB；ChildB(P) -a-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    childB: ParentB;

    constructor(childB: ParentB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ParentA;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB{ParentB} -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB{ParentB} -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -a-> ChildA{ParentA} -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -a-> ChildA{ParentA} -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(S) / ChildB(P)，ac

**背景**：ChildA(S) -a-> ParentB；ChildB(P) -c-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ParentB;
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    childA: ParentA;

    constructor(childA: ParentA) {
        super();
        this.childA = childA;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ParentA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ChildA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA{ParentA} -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA{ParentA} -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(S) / ChildB(P)，cc

**背景**：ChildA(S) -c-> ParentB；ChildB(P) -c-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    childB: ParentB;

    constructor(childB: ParentB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    childA: ParentA;

    constructor(childA: ParentA) {
        super();
        this.childA = childA;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB{ParentB} -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB{ParentB} -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA{ParentA} -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA{ParentA} -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(P) / ChildB(S)，aa

**背景**：ChildA(P) -a-> ParentB；ChildB(S) -a-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ParentB;
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ParentA;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -a-> ChildB{ParentB} -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -a-> ChildB{ParentB} -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ParentB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ChildB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### ChildA(P) / ChildB(S)，ca

**背景**：ChildA(P) -c-> ParentB；ChildB(S) -a-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    childB: ParentB;

    constructor(childB: ParentB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ParentA;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB{ParentB} -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB{ParentB} -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ParentB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ChildB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### ChildA(P) / ChildB(S)，ac

**背景**：ChildA(P) -a-> ParentB；ChildB(S) -c-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ParentB;
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    childA: ParentA;

    constructor(childA: ParentA) {
        super();
        this.childA = childA;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -a-> ChildB{ParentB} -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -a-> ChildB{ParentB} -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA{ParentA} -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA{ParentA} -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(P) / ChildB(S)，cc

**背景**：ChildA(P) -c-> ParentB；ChildB(S) -c-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    childB: ParentB;

    constructor(childB: ParentB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    childA: ParentA;

    constructor(childA: ParentA) {
        super();
        this.childA = childA;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB{ParentB} -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB{ParentB} -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA{ParentA} -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA{ParentA} -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### 组 2：ChildA 依赖 ChildB，ChildB 依赖 ParentA

#### ChildA(S) / ChildB(P)，aa

**背景**：ChildA(S) -a-> ChildB；ChildB(P) -a-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ParentA;
}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ChildB;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ParentA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ChildA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；再次解析 ChildB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -a-> ChildA{ParentA} -a-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；再次解析 ChildB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -a-> ChildA{ParentA} -a-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(S) / ChildB(P)，ca

**背景**：ChildA(S) -c-> ChildB；ChildB(P) -a-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ParentA;
}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    childB: ChildB;

    constructor(childB: ChildB) {
        super();
        this.childB = childB;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；再次解析 ChildB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -a-> ChildA{ParentA} -c-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；再次解析 ChildB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -a-> ChildA{ParentA} -c-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(S) / ChildB(P)，ac

**背景**：ChildA(S) -a-> ChildB；ChildB(P) -c-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    childA: ParentA;

    constructor(childA: ParentA) {
        super();
        this.childA = childA;
    }
}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ChildB;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ParentA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ChildA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ChildB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA{ParentA} -a-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ChildB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA{ParentA} -a-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(S) / ChildB(P)，cc

**背景**：ChildA(S) -c-> ChildB；ChildB(P) -c-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    childA: ParentA;

    constructor(childA: ParentA) {
        super();
        this.childA = childA;
    }
}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    childB: ChildB;

    constructor(childB: ChildB) {
        super();
        this.childB = childB;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；再次解析 ChildB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA{ParentA} -c-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；再次解析 ChildB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA{ParentA} -c-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(P) / ChildB(S)，aa

**背景**：ChildA(P) -a-> ChildB；ChildB(S) -a-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ParentA;
}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ChildB;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -a-> ChildB -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -a-> ChildB -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ParentB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ChildB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### ChildA(P) / ChildB(S)，ca

**背景**：ChildA(P) -c-> ChildB；ChildB(S) -a-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ParentA;
}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    childB: ChildB;

    constructor(childB: ChildB) {
        super();
        this.childB = childB;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB -a-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ParentB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ChildB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### ChildA(P) / ChildB(S)，ac

**背景**：ChildA(P) -a-> ChildB；ChildB(S) -c-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    childA: ParentA;

    constructor(childA: ParentA) {
        super();
        this.childA = childA;
    }
}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ChildB;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -a-> ChildB -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -a-> ChildB -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ChildB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA{ParentA} -a-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ChildB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA{ParentA} -a-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(P) / ChildB(S)，cc

**背景**：ChildA(P) -c-> ChildB；ChildB(S) -c-> ParentA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    childA: ParentA;

    constructor(childA: ParentA) {
        super();
        this.childA = childA;
    }
}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    childB: ChildB;

    constructor(childB: ChildB) {
        super();
        this.childB = childB;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；再次解析 ParentA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB -c-> ChildA{ParentA}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；再次解析 ChildB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA{ParentA} -c-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ParentA，尚未执行构造函数体；ChildA 等待构造依赖 ChildB，尚未执行构造函数体；再次解析 ChildB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA{ParentA} -c-> ChildB`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### 组 3：ChildA 依赖 ParentB，ChildB 依赖 ChildA

#### ChildA(S) / ChildB(P)，aa

**背景**：ChildA(S) -a-> ParentB；ChildB(P) -a-> ChildA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ParentB;
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ChildA;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ParentA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ChildA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -a-> ChildA -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -a-> ChildA -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(S) / ChildB(P)，ca

**背景**：ChildA(S) -c-> ParentB；ChildB(P) -a-> ChildA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    childB: ParentB;

    constructor(childB: ParentB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ChildA;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ChildA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB{ParentB} -a-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ChildA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB{ParentB} -a-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -a-> ChildA -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -a-> ChildA -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(S) / ChildB(P)，ac

**背景**：ChildA(S) -a-> ParentB；ChildB(P) -c-> ChildA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ParentB;
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    childA: ChildA;

    constructor(childA: ChildA) {
        super();
        this.childA = childA;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ParentA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；回到已完成构造的 ChildA(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildA；`result.childB.childA === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildA。
-   再次通过 ChildA 获取时返回原来的 ChildA，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(S) / ChildB(P)，cc

**背景**：ChildA(S) -c-> ParentB；ChildB(P) -c-> ChildA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    childB: ParentB;

    constructor(childB: ParentB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    childA: ChildA;

    constructor(childA: ChildA) {
        super();
        this.childA = childA;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；再次解析 ChildA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB{ParentB} -c-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；再次解析 ChildA → ChildA，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB{ParentB} -c-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(P) / ChildB(S)，aa

**背景**：ChildA(P) -a-> ParentB；ChildB(S) -a-> ChildA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ParentB;
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ChildA;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；再次解析 ChildA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -a-> ChildB{ParentB} -a-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 完成构造，再注入字段；再次解析 ChildA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -a-> ChildB{ParentB} -a-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ParentB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 完成构造，再注入字段；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ChildB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### ChildA(P) / ChildB(S)，ca

**背景**：ChildA(P) -c-> ParentB；ChildB(S) -a-> ChildA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    childB: ParentB;

    constructor(childB: ParentB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ChildA;
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ChildA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB{ParentB} -a-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 完成构造，再注入字段；再次解析 ChildA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB{ParentB} -a-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ParentB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 完成构造，再注入字段；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；回到已完成构造的 ChildB(S)，取得本批次早期实例。

**结果**：

-   成功返回 ChildB；`result.childA.childB === result`，回边指向入口实例。
-   构造次数为 ChildA=1、ChildB=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 ChildB。
-   再次通过 ChildB 获取时返回原来的 ChildB，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### ChildA(P) / ChildB(S)，ac

**背景**：ChildA(P) -a-> ParentB；ChildB(S) -c-> ChildA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ParentB;
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    childA: ChildA;

    constructor(childA: ChildA) {
        super();
        this.childA = childA;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；再次解析 ChildA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -a-> ChildB{ParentB} -c-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 完成构造，再注入字段；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；再次解析 ChildA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -a-> ChildB{ParentB} -c-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；ChildA 完成构造，再注入字段；再次解析 ParentB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA -a-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=1、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### ChildA(P) / ChildB(S)，cc

**背景**：ChildA(P) -c-> ParentB；ChildB(S) -c-> ChildA。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    childB: ParentB;

    constructor(childB: ParentB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    childA: ChildA;

    constructor(childA: ChildA) {
        super();
        this.childA = childA;
    }
}
```

##### 从 ParentA 请求

**过程**：调用 `application.getComponent(ParentA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；再次解析 ChildA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA{ParentA} -c-> ChildB{ParentB} -c-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildA 请求

**过程**：调用 `application.getComponent(ChildA)`；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；再次解析 ChildA → ChildA，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildA -c-> ChildB{ParentB} -c-> ChildA`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ParentB 请求

**过程**：调用 `application.getComponent(ParentB)`；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB{ParentB} -c-> ChildA -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 ChildB 请求

**过程**：调用 `application.getComponent(ChildB)`；ChildB 等待构造依赖 ChildA，尚未执行构造函数体；ChildA 等待构造依赖 ParentB，尚未执行构造函数体；再次解析 ParentB → ChildB，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `ChildB -c-> ChildA -c-> ChildB{ParentB}`；没有返回半初始化对象。
-   构造次数为 ChildA=0、ChildB=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### 组 4：ChildA 依赖 ChildB，ChildB 依赖 ChildA

#### ChildA(S) / ChildB(P)，aa

**背景**：ParentA(S)、ChildA(S)、ParentB(P)、ChildB(P)；ChildA 先声明，其对 ChildB 的依赖值为 undefined，ChildB 对 ChildA 的依赖有效。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ChildB;
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ChildA;
}
```

**过程**：

1. 在全新 Application 中连续两次请求 ParentA。ChildA 的 childB 依赖为 undefined，不触发 ChildB 创建。
2. 另建全新 Application，连续两次请求 ParentB。每次实际创建 ChildB 时取得 ChildA，ChildA 的 childB 依赖仍为 undefined。

**结果**：

-   ParentA 入口：两次返回同一 ChildA，构造、init、start 各一次；两个结果 childB 均为 undefined，ChildB 未创建。缓存只有 ChildA。
-   ParentB 入口：两次返回不同 ChildB，共享同一 ChildA；ChildB 构造、init、start 各两次，ChildA 各一次；缓存只有 ChildA。
-   ParentB 的两个结果均满足 `result.childA.childB === undefined`；不抛 CO10013，不因丢失的声明依赖假定存在真实闭环。

#### ChildA(S) / ChildB(P)，ca

**背景**：ParentA(S)、ChildA(S)、ParentB(P)、ChildB(P)；ChildA 先声明，其对 ChildB 的依赖值为 undefined，ChildB 对 ChildA 的依赖有效。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    childB: ChildB;

    constructor(childB: ChildB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ChildA;
}
```

**过程**：

1. 在全新 Application 中连续两次请求 ParentA。ChildA 的 childB 依赖为 undefined，不触发 ChildB 创建。
2. 另建全新 Application，连续两次请求 ParentB。每次实际创建 ChildB 时取得 ChildA，ChildA 的 childB 依赖仍为 undefined。

**结果**：

-   ParentA 入口：两次返回同一 ChildA，构造、init、start 各一次；两个结果 childB 均为 undefined，ChildB 未创建。缓存只有 ChildA。
-   ParentB 入口：两次返回不同 ChildB，共享同一 ChildA；ChildB 构造、init、start 各两次，ChildA 各一次；缓存只有 ChildA。
-   ParentB 的两个结果均满足 `result.childA.childB === undefined`；不抛 CO10013，不因丢失的声明依赖假定存在真实闭环。

#### ChildA(S) / ChildB(P)，ac

**背景**：ParentA(S)、ChildA(S)、ParentB(P)、ChildB(P)；ChildA 先声明，其对 ChildB 的依赖值为 undefined，ChildB 对 ChildA 的依赖有效。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ChildB;
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    childA: ChildA;

    constructor(childA: ChildA) {
        super();
        this.childA = childA;
    }
}
```

**过程**：

1. 在全新 Application 中连续两次请求 ParentA。ChildA 的 childB 依赖为 undefined，不触发 ChildB 创建。
2. 另建全新 Application，连续两次请求 ParentB。每次实际创建 ChildB 时取得 ChildA，ChildA 的 childB 依赖仍为 undefined。

**结果**：

-   ParentA 入口：两次返回同一 ChildA，构造、init、start 各一次；两个结果 childB 均为 undefined，ChildB 未创建。缓存只有 ChildA。
-   ParentB 入口：两次返回不同 ChildB，共享同一 ChildA；ChildB 构造、init、start 各两次，ChildA 各一次；缓存只有 ChildA。
-   ParentB 的两个结果均满足 `result.childA.childB === undefined`；不抛 CO10013，不因丢失的声明依赖假定存在真实闭环。

#### ChildA(S) / ChildB(P)，cc

**背景**：ParentA(S)、ChildA(S)、ParentB(P)、ChildB(P)；ChildA 先声明，其对 ChildB 的依赖值为 undefined，ChildB 对 ChildA 的依赖有效。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class ParentA {}

@scope(SCOPE.Prototype)
@component()
class ParentB {}

@scope(SCOPE.Singleton)
@component()
class ChildA extends ParentA {
    childB: ChildB;

    constructor(childB: ChildB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Prototype)
@component()
class ChildB extends ParentB {
    childA: ChildA;

    constructor(childA: ChildA) {
        super();
        this.childA = childA;
    }
}
```

**过程**：

1. 在全新 Application 中连续两次请求 ParentA。ChildA 的 childB 依赖为 undefined，不触发 ChildB 创建。
2. 另建全新 Application，连续两次请求 ParentB。每次实际创建 ChildB 时取得 ChildA，ChildA 的 childB 依赖仍为 undefined。

**结果**：

-   ParentA 入口：两次返回同一 ChildA，构造、init、start 各一次；两个结果 childB 均为 undefined，ChildB 未创建。缓存只有 ChildA。
-   ParentB 入口：两次返回不同 ChildB，共享同一 ChildA；ChildB 构造、init、start 各两次，ChildA 各一次；缓存只有 ChildA。
-   ParentB 的两个结果均满足 `result.childA.childB === undefined`；不抛 CO10013，不因丢失的声明依赖假定存在真实闭环。

#### ChildA(P) / ChildB(S)，aa

**背景**：ParentA(P)、ChildA(P)、ParentB(S)、ChildB(S)；ChildA 先声明，其对 ChildB 的依赖值为 undefined，ChildB 对 ChildA 的依赖有效。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ChildB;
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ChildA;
}
```

**过程**：

1. 在全新 Application 中连续两次请求 ParentA。ChildA 的 childB 依赖为 undefined，不触发 ChildB 创建。
2. 另建全新 Application，连续两次请求 ParentB。每次实际创建 ChildB 时取得 ChildA，ChildA 的 childB 依赖仍为 undefined。

**结果**：

-   ParentA 入口：两次返回不同 ChildA，构造、init、start 各两次；两个结果 childB 均为 undefined，ChildB 未创建。缓存没有业务组件。
-   ParentB 入口：两次返回同一 ChildB，它持有同一个 ChildA；ChildB、ChildA 构造、init、start 各一次；缓存只有 ChildB。
-   ParentB 的两个结果均满足 `result.childA.childB === undefined`；不抛 CO10013，不因丢失的声明依赖假定存在真实闭环。

#### ChildA(P) / ChildB(S)，ca

**背景**：ParentA(P)、ChildA(P)、ParentB(S)、ChildB(S)；ChildA 先声明，其对 ChildB 的依赖值为 undefined，ChildB 对 ChildA 的依赖有效。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    childB: ChildB;

    constructor(childB: ChildB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    @autowired()
    childA: ChildA;
}
```

**过程**：

1. 在全新 Application 中连续两次请求 ParentA。ChildA 的 childB 依赖为 undefined，不触发 ChildB 创建。
2. 另建全新 Application，连续两次请求 ParentB。每次实际创建 ChildB 时取得 ChildA，ChildA 的 childB 依赖仍为 undefined。

**结果**：

-   ParentA 入口：两次返回不同 ChildA，构造、init、start 各两次；两个结果 childB 均为 undefined，ChildB 未创建。缓存没有业务组件。
-   ParentB 入口：两次返回同一 ChildB，它持有同一个 ChildA；ChildB、ChildA 构造、init、start 各一次；缓存只有 ChildB。
-   ParentB 的两个结果均满足 `result.childA.childB === undefined`；不抛 CO10013，不因丢失的声明依赖假定存在真实闭环。

#### ChildA(P) / ChildB(S)，ac

**背景**：ParentA(P)、ChildA(P)、ParentB(S)、ChildB(S)；ChildA 先声明，其对 ChildB 的依赖值为 undefined，ChildB 对 ChildA 的依赖有效。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    @autowired()
    childB: ChildB;
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    childA: ChildA;

    constructor(childA: ChildA) {
        super();
        this.childA = childA;
    }
}
```

**过程**：

1. 在全新 Application 中连续两次请求 ParentA。ChildA 的 childB 依赖为 undefined，不触发 ChildB 创建。
2. 另建全新 Application，连续两次请求 ParentB。每次实际创建 ChildB 时取得 ChildA，ChildA 的 childB 依赖仍为 undefined。

**结果**：

-   ParentA 入口：两次返回不同 ChildA，构造、init、start 各两次；两个结果 childB 均为 undefined，ChildB 未创建。缓存没有业务组件。
-   ParentB 入口：两次返回同一 ChildB，它持有同一个 ChildA；ChildB、ChildA 构造、init、start 各一次；缓存只有 ChildB。
-   ParentB 的两个结果均满足 `result.childA.childB === undefined`；不抛 CO10013，不因丢失的声明依赖假定存在真实闭环。

#### ChildA(P) / ChildB(S)，cc

**背景**：ParentA(P)、ChildA(P)、ParentB(S)、ChildB(S)；ChildA 先声明，其对 ChildB 的依赖值为 undefined，ChildB 对 ChildA 的依赖有效。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class ParentA {}

@scope(SCOPE.Singleton)
@component()
class ParentB {}

@scope(SCOPE.Prototype)
@component()
class ChildA extends ParentA {
    childB: ChildB;

    constructor(childB: ChildB) {
        super();
        this.childB = childB;
    }
}

@scope(SCOPE.Singleton)
@component()
class ChildB extends ParentB {
    childA: ChildA;

    constructor(childA: ChildA) {
        super();
        this.childA = childA;
    }
}
```

**过程**：

1. 在全新 Application 中连续两次请求 ParentA。ChildA 的 childB 依赖为 undefined，不触发 ChildB 创建。
2. 另建全新 Application，连续两次请求 ParentB。每次实际创建 ChildB 时取得 ChildA，ChildA 的 childB 依赖仍为 undefined。

**结果**：

-   ParentA 入口：两次返回不同 ChildA，构造、init、start 各两次；两个结果 childB 均为 undefined，ChildB 未创建。缓存没有业务组件。
-   ParentB 入口：两次返回同一 ChildB，它持有同一个 ChildA；ChildB、ChildA 构造、init、start 各一次；缓存只有 ChildB。
-   ParentB 的两个结果均满足 `result.childA.childB === undefined`；不抛 CO10013，不因丢失的声明依赖假定存在真实闭环。

## 五、循环由唯一子类引入

本模块明确验证无依赖的 Parent 被 Child 替换后，依赖分析必须基于实际 Child。Parent、B、Child 按示例顺序声明；每个 scope 与注入方式组合独立测试。

### 回边引用 已声明的 Parent

#### Child(S) / B(P)，aa

**背景**：Child(S) -a-> B；B(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

##### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### Child(S) / B(P)，ca

**背景**：Child(S) -c-> B；B(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

##### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### Child(S) / B(P)，ac

**背景**：Child(S) -a-> B；B(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

##### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 Parent，尚未执行构造函数体；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

##### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### Child(S) / B(P)，cc

**背景**：Child(S) -c-> B；B(P) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

##### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### Child(P) / B(S)，aa

**背景**：Child(P) -a-> B；B(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

##### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；Child 完成构造，再注入字段；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### Child(P) / B(S)，ca

**背景**：Child(P) -c-> B；B(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

##### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；Child 等待构造依赖 B，尚未执行构造函数体；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### Child(P) / B(S)，ac

**背景**：Child(P) -a-> B；B(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

##### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 Parent，尚未执行构造函数体；Child 完成构造，再注入字段；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### Child(P) / B(S)，cc

**背景**：Child(P) -c-> B；B(S) -c-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

##### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -c-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 等待构造依赖 B，尚未执行构造函数体；B 等待构造依赖 Parent，尚未执行构造函数体；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -c-> B -c-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

##### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 等待构造依赖 Parent，尚未执行构造函数体；Child 等待构造依赖 B，尚未执行构造函数体；再次解析 B → B，因单例尚未完成构造而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -c-> Child{Parent} -c-> B`；没有返回半初始化对象。
-   构造次数为 Child=0、B=0；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### 回边引用 后声明的 Child

#### Child(S) / B(P)，aa

**背景**：Parent(S) 无自有依赖；B(P) 在 Child(S) 声明前引用 Child，该依赖在装饰器求值后为 undefined。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    child: Child;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

**过程**：

1. 在同一 Application 连续两次请求 Parent，保存 first、second 及其 b 属性。
2. 随后独立请求 B，记录 thirdB，检查其 child 属性及已有 Child 持有的 B。

**结果**：

-   first、second 是同一个 Child，持有同一个 B；独立获取的 thirdB 是新的 B；所有 B.child 均为 undefined。Child 构造、init、start 各一次，B 各两次；缓存只有 Child。
-   不抛 CO10013；缺失的依赖不触发 Child 创建，也不构成运行时回边。

#### Child(S) / B(P)，ca

**背景**：Parent(S) 无自有依赖；B(P) 在 Child(S) 声明前引用 Child，该依赖在装饰器求值后为 undefined。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    child: Child;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

**过程**：

1. 在同一 Application 连续两次请求 Parent，保存 first、second 及其 b 属性。
2. 随后独立请求 B，记录 thirdB，检查其 child 属性及已有 Child 持有的 B。

**结果**：

-   first、second 是同一个 Child，持有同一个 B；独立获取的 thirdB 是新的 B；所有 B.child 均为 undefined。Child 构造、init、start 各一次，B 各两次；缓存只有 Child。
-   不抛 CO10013；缺失的依赖不触发 Child 创建，也不构成运行时回边。

#### Child(S) / B(P)，ac

**背景**：Parent(S) 无自有依赖；B(P) 在 Child(S) 声明前引用 Child，该依赖在装饰器求值后为 undefined。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    child: Child;

    constructor(child: Child) {
        this.child = child;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

**过程**：

1. 在同一 Application 连续两次请求 Parent，保存 first、second 及其 b 属性。
2. 随后独立请求 B，记录 thirdB，检查其 child 属性及已有 Child 持有的 B。

**结果**：

-   first、second 是同一个 Child，持有同一个 B；独立获取的 thirdB 是新的 B；所有 B.child 均为 undefined。Child 构造、init、start 各一次，B 各两次；缓存只有 Child。
-   不抛 CO10013；缺失的依赖不触发 Child 创建，也不构成运行时回边。

#### Child(S) / B(P)，cc

**背景**：Parent(S) 无自有依赖；B(P) 在 Child(S) 声明前引用 Child，该依赖在装饰器求值后为 undefined。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    child: Child;

    constructor(child: Child) {
        this.child = child;
    }
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

**过程**：

1. 在同一 Application 连续两次请求 Parent，保存 first、second 及其 b 属性。
2. 随后独立请求 B，记录 thirdB，检查其 child 属性及已有 Child 持有的 B。

**结果**：

-   first、second 是同一个 Child，持有同一个 B；独立获取的 thirdB 是新的 B；所有 B.child 均为 undefined。Child 构造、init、start 各一次，B 各两次；缓存只有 Child。
-   不抛 CO10013；缺失的依赖不触发 Child 创建，也不构成运行时回边。

#### Child(P) / B(S)，aa

**背景**：Parent(P) 无自有依赖；B(S) 在 Child(P) 声明前引用 Child，该依赖在装饰器求值后为 undefined。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    child: Child;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

**过程**：

1. 在同一 Application 连续两次请求 Parent，保存 first、second 及其 b 属性。
2. 随后独立请求 B，记录 thirdB，检查其 child 属性及已有 Child 持有的 B。

**结果**：

-   first、second 是不同 Child，持有同一个 B；thirdB 为该 B；B.child 为 undefined。Child 构造、init、start 各两次，B 各一次；缓存只有 B。
-   不抛 CO10013；缺失的依赖不触发 Child 创建，也不构成运行时回边。

#### Child(P) / B(S)，ca

**背景**：Parent(P) 无自有依赖；B(S) 在 Child(P) 声明前引用 Child，该依赖在装饰器求值后为 undefined。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    child: Child;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

**过程**：

1. 在同一 Application 连续两次请求 Parent，保存 first、second 及其 b 属性。
2. 随后独立请求 B，记录 thirdB，检查其 child 属性及已有 Child 持有的 B。

**结果**：

-   first、second 是不同 Child，持有同一个 B；thirdB 为该 B；B.child 为 undefined。Child 构造、init、start 各两次，B 各一次；缓存只有 B。
-   不抛 CO10013；缺失的依赖不触发 Child 创建，也不构成运行时回边。

#### Child(P) / B(S)，ac

**背景**：Parent(P) 无自有依赖；B(S) 在 Child(P) 声明前引用 Child，该依赖在装饰器求值后为 undefined。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    child: Child;

    constructor(child: Child) {
        this.child = child;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

**过程**：

1. 在同一 Application 连续两次请求 Parent，保存 first、second 及其 b 属性。
2. 随后独立请求 B，记录 thirdB，检查其 child 属性及已有 Child 持有的 B。

**结果**：

-   first、second 是不同 Child，持有同一个 B；thirdB 为该 B；B.child 为 undefined。Child 构造、init、start 各两次，B 各一次；缓存只有 B。
-   不抛 CO10013；缺失的依赖不触发 Child 创建，也不构成运行时回边。

#### Child(P) / B(S)，cc

**背景**：Parent(P) 无自有依赖；B(S) 在 Child(P) 声明前引用 Child，该依赖在装饰器求值后为 undefined。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    child: Child;

    constructor(child: Child) {
        this.child = child;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

**过程**：

1. 在同一 Application 连续两次请求 Parent，保存 first、second 及其 b 属性。
2. 随后独立请求 B，记录 thirdB，检查其 child 属性及已有 Child 持有的 B。

**结果**：

-   first、second 是不同 Child，持有同一个 B；thirdB 为该 B；B.child 为 undefined。Child 构造、init、start 各两次，B 各一次；缓存只有 B。
-   不抛 CO10013；缺失的依赖不触发 Child 创建，也不构成运行时回边。

## 六、继承祖先类的依赖注入

本模块验证连续注册父类的字段收集、未注册祖先的截断、同名覆盖与构造依赖边界。每个示例中已注册类均显式声明 scope；未注册类不添加 component 或 scope 装饰器。每次调用前清空该次的创建顺序记录，但累计生命周期计数不清零。

### 场景 1：父类字段注入 B，B 的字段前向引用 Parent（Child=S，B=P）

**背景**：B(P) 先于 Parent(S)、Child(S) 声明；Parent.b 是被继承的字段，B.parent 的声明目标尚未赋值，装饰器收到 undefined。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class Parent {
    @autowired()
    b: B;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {}
```

**过程**：

1. 依次调用两次 `application.getComponent(Parent)`，保存 first、second。
2. 请求解析为 Child，收集 Parent.b 并解析 B；B 的字段为 undefined，不再请求 Parent。

**结果**：

-   两个结果均为 Child，b 均为 B，`first.b.parent === undefined`、`second.b.parent === undefined`；不抛 CO10013。
-   first === second 且 first.b === second.b；Child、B 的构造、init、start 各累计一次；业务缓存只有 Child。

### 场景 1：父类字段注入 B，B 的字段前向引用 Parent（Child=P，B=S）

**背景**：B(S) 先于 Parent(P)、Child(P) 声明；Parent.b 是被继承的字段，B.parent 的声明目标尚未赋值，装饰器收到 undefined。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class Parent {
    @autowired()
    b: B;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {}
```

**过程**：

1. 依次调用两次 `application.getComponent(Parent)`，保存 first、second。
2. 请求解析为 Child，收集 Parent.b 并解析 B；B 的字段为 undefined，不再请求 Parent。

**结果**：

-   两个结果均为 Child，b 均为 B，`first.b.parent === undefined`、`second.b.parent === undefined`；不抛 CO10013。
-   first !== second 且 first.b === second.b；Child 构造、init、start 各累计两次，B 各一次；业务缓存只有 B。

### 场景 2：父类字段注入 B，B 的构造参数前向引用 Parent（Child=S，B=P）

**背景**：B(P) 先于 Parent(S)、Child(S) 声明；Parent.b 是被继承的字段，B.parent 的声明目标尚未赋值，装饰器收到 undefined。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Singleton)
@component()
class Parent {
    @autowired()
    b: B;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {}
```

**过程**：

1. 依次调用两次 `application.getComponent(Parent)`，保存 first、second。
2. 请求解析为 Child，收集 Parent.b 并解析 B；B 的构造参数为 undefined，不再请求 Parent。

**结果**：

-   两个结果均为 Child，b 均为 B，`first.b.parent === undefined`、`second.b.parent === undefined`；不抛 CO10013。
-   first === second 且 first.b === second.b；Child、B 的构造、init、start 各累计一次；业务缓存只有 Child。

### 场景 2：父类字段注入 B，B 的构造参数前向引用 Parent（Child=P，B=S）

**背景**：B(S) 先于 Parent(P)、Child(P) 声明；Parent.b 是被继承的字段，B.parent 的声明目标尚未赋值，装饰器收到 undefined。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class Parent {
    @autowired()
    b: B;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {}
```

**过程**：

1. 依次调用两次 `application.getComponent(Parent)`，保存 first、second。
2. 请求解析为 Child，收集 Parent.b 并解析 B；B 的构造参数为 undefined，不再请求 Parent。

**结果**：

-   两个结果均为 Child，b 均为 B，`first.b.parent === undefined`、`second.b.parent === undefined`；不抛 CO10013。
-   first !== second 且 first.b === second.b；Child 构造、init、start 各累计两次，B 各一次；业务缓存只有 B。

### 场景 3：注册父类和子类按继承顺序注入字段

**背景**：A(S)、B(P) 在 Parent(P)、Child(P) 前声明；Parent.a、Child.b 分别声明不同的注入字段。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class A {}

@scope(SCOPE.Prototype)
@component()
class B {}

@scope(SCOPE.Prototype)
@component()
class Parent {
    @autowired()
    a: A;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

**过程**：

1. 清空创建顺序，首次请求 Parent，保存 first 和 A、B 的实际创建顺序。
2. 再次清空创建顺序，第二次请求 Parent，保存 second 和此次依赖创建顺序。
3. 分别读取 Parent 和 Child 的自有 autowired 字段元数据，检查收集操作是否污染父类元数据。

**结果**：

-   first、second 是不同 Child；first.a、second.a 是 A，first.b、second.b 是 B；两个 B 不同。
-   两个 Child 共享 A；首次依赖创建顺序为 `[A, B]`，第二次为 `[B]`；Child、B 的构造、init、start 各两次，A 各一次；业务缓存只有 A。
-   Parent 自有字段元数据为 `[a]`，Child 自有字段元数据为 `[b]`，未把继承字段写回 Child 的自有元数据。

### 场景 4：继承字段保留父类 qualifier

**背景**：DependencyBase(S) 有两个已注册后代 DependencyA(S)、DependencyB(P)；Parent(P).service 通过 qualifier 明确选择 DependencyB，Child(P) 不覆盖该字段。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class DependencyBase {}

@scope(SCOPE.Singleton)
@component()
class DependencyA extends DependencyBase {}

@scope(SCOPE.Prototype)
@component()
class DependencyB extends DependencyBase {}

@scope(SCOPE.Prototype)
@component()
class Parent {
    @qualifier('DependencyB')
    @autowired()
    service: DependencyBase;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {}
```

**过程**：

1. 在同一 Application 连续两次请求 Parent，保存 first、second。
2. 收集继承字段 service 时同时读取声明在 Parent 上的 qualifier，用 DependencyB 的实际组件定义进行注入。

**结果**：

-   first、second 是不同 Child，service 均为 DependencyB，且两个 service 对象不同。
-   Child、DependencyB 构造、init、start 各累计两次；DependencyA、DependencyBase 未作为独立对象创建；没有业务单例缓存。
-   不能丢失 qualifier 后随机选择后代，也不能按依赖声明类型的 scope 缓存实际多例。

### 场景 5：未注册中间父类切断字段收集

**背景**：Base(S) 与 Child(P) 已注册，中间的 Middle 未注册；Base.a、Middle.b、Child.c 分别依赖 A(P)、B(P)、C(S)。Base 的唯一已注册后代为 Child。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class A {}

@scope(SCOPE.Prototype)
@component()
class B {}

@scope(SCOPE.Singleton)
@component()
class C {}

@scope(SCOPE.Singleton)
@component()
class Base {
    @autowired()
    a: A;
}

class Middle extends Base {
    @autowired()
    b: B;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Middle {
    @autowired()
    c: C;
}
```

**过程**：

1. 连续两次请求 `application.getComponent(Base)`，分别保存 first、second。
2. 实际创建 Child，向上遇到未注册的 Middle 立即停止字段收集，只注入 Child.c。

**结果**：

-   first、second 是不同 Child，a、b 均为 undefined；A、B 从未创建，Base、Middle 不作为独立对象创建。
-   两个结果共享同一个 C；Child 构造、init、start 各两次，C 各一次；业务缓存只有 C，Base 的 S 不改变实际 Child 的 P。

### 场景 6：三层注册时通过 qualifier 选择 Child

**背景**：Base(P)、Middle(P)、Child(P) 连续注册；Base 有 Middle 与 Child 两个已注册后代。三层字段分别依赖 A(S)、B(P)、C(S)。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class A {}

@scope(SCOPE.Prototype)
@component()
class B {}

@scope(SCOPE.Singleton)
@component()
class C {}

@scope(SCOPE.Prototype)
@component()
class Base {
    @autowired()
    a: A;
}

@scope(SCOPE.Prototype)
@component()
class Middle extends Base {
    @autowired()
    b: B;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Middle {
    @autowired()
    c: C;
}
```

**过程**：

1. 两次调用 `application.getComponent(Base, { qualifier: 'Child' })`，保存 first、second。
2. 按 Base、Middle、Child 顺序收集 a、b、c，分别解析其依赖；每次请求记录实际新建的依赖顺序。

**结果**：

-   两个结果均为 Child 且身份不同；a、b、c 分别为 A、B、C；两个 B 不同；明确的 qualifier 消除了多个后代的选择歧义。
-   两个结果共享 A、C；首次依赖创建顺序为 `[A, B, C]`，第二次为 `[B]`；Child、B 的构造、init、start 各两次，A、C 各一次；业务缓存只有 A、C。

### 场景 7：未注册祖先后的已注册父类字段仍注入

**背景**：Base 未注册，Middle(P)、Child(P) 连续注册；Base.a、Middle.b、Child.c 分别依赖 A(P)、B(S)、C(P)。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class A {}

@scope(SCOPE.Singleton)
@component()
class B {}

@scope(SCOPE.Prototype)
@component()
class C {}

class Base {
    @autowired()
    a: A;
}

@scope(SCOPE.Prototype)
@component()
class Middle extends Base {
    @autowired()
    b: B;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Middle {
    @autowired()
    c: C;
}
```

**过程**：

1. 连续两次调用 `application.getComponent(Middle)`，保存 first、second。
2. 请求解析为 Child，收集 Middle.b 与 Child.c，在未注册 Base 处停止；按 b、c 的顺序注入。

**结果**：

-   first、second 为不同 Child；a 均为 undefined，A 从未创建；b 均为 B，c 均为 C，两个 C 不同。
-   两个结果共享 B；Child、C 构造、init、start 各两次，B 各一次；业务缓存只有 B。

### 场景 8：同名字段覆盖父类 qualifier

**背景**：Parent(P).service 选择 DependencyA(S)，Child(P).service 选择 DependencyB(P)；两个依赖都继承已注册 DependencyBase(S)。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class DependencyBase {}

@scope(SCOPE.Singleton)
@component()
class DependencyA extends DependencyBase {}

@scope(SCOPE.Prototype)
@component()
class DependencyB extends DependencyBase {}

@scope(SCOPE.Prototype)
@component()
class Parent {
    @qualifier('DependencyA')
    @autowired()
    service: DependencyBase;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @qualifier('DependencyB')
    @autowired()
    service: DependencyBase;
}
```

**过程**：

1. 连续两次请求 Parent，保存 first、second；分别记录 DependencyA、DependencyB 的创建次数。
2. 先合并字段声明，以 Child.service 及其 qualifier 覆盖 Parent.service，再对最终字段进行一次注入。

**结果**：

-   first、second 是不同 Child；两个 service 均为 DependencyB 且身份不同。
-   每次请求只创建一个 DependencyB；Child、DependencyB 构造、init、start 各两次，DependencyA 为 0；没有业务单例缓存。
-   不能先创建父字段选择的 DependencyA 再用 DependencyB 覆盖；同名字段只注入一次。

### 场景 9：子类无显式构造函数时不继承父类构造依赖

**背景**：Parent(P) 构造函数依赖 A(S)；Child(P) 未显式声明构造函数。Child.b 另行字段依赖 B(S)。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class A {}

@scope(SCOPE.Singleton)
@component()
class B {}

@scope(SCOPE.Prototype)
@component()
class Parent {
    a: A;

    constructor(a: A) {
        this.a = a;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

**过程**：

1. 清空 A 的创建计数，连续两次请求 Parent。
2. 容器只读取 Child 自身的构造注入声明；Child 默认构造函数调用 Parent 时未传入 a。随后正常注入 Child.b。

**结果**：

-   两个结果是不同 Child，a 均为 undefined；A 从未创建，也没有 A 的单例缓存。
-   两个 Child 共享 B；Child 构造、init、start 各两次，B 各一次；业务缓存只有 B。

### 场景 10：实际子类构造依赖形成回边（Child=S，B=P）

**背景**：按 X、Parent、B、Child 顺序声明；Parent(S) 构造依赖 X(S)，Child(S) 构造依赖 B(P) 并调用 super(undefined)，B.parent 字段依赖已声明的 Parent。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class X {}

@scope(SCOPE.Singleton)
@component()
class Parent {
    x: X;

    constructor(x: X) {
        this.x = x;
    }
}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super(undefined);
        this.b = b;
    }
}
```

**过程**：

1. 在全新 Application 中请求 Parent；Child 先请求构造依赖 B，B 完成构造后注入 parent，重新解析到尚未完成创建的 Child。
2. 另建全新 Application 从 B 请求：先完成 B 构造并注入 parent，再进入 Child 的构造依赖解析。

**结果**：

-   Parent 入口抛 `CO10013`，路径为 `Child{Parent} -c-> B -a-> Child{Parent}`；Child 构造 0 次，B 构造 1 次，init、start 均为 0；本批次没有业务单例入缓存。
-   X 从未创建；Parent 的构造依赖未被继承到 Child。
-   B 入口抛 CO10013，路径为 `B -a-> Child{Parent} -c-> B`；B 构造 1 次，Child 构造 0 次，init、start 均为 0，没有业务单例入缓存，X 未创建。

### 场景 10：实际子类构造依赖形成回边（Child=P，B=S）

**背景**：按 X、Parent、B、Child 顺序声明；Parent(P) 构造依赖 X(S)，Child(P) 构造依赖 B(S) 并调用 super(undefined)，B.parent 字段依赖已声明的 Parent。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class X {}

@scope(SCOPE.Prototype)
@component()
class Parent {
    x: X;

    constructor(x: X) {
        this.x = x;
    }
}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super(undefined);
        this.b = b;
    }
}
```

**过程**：

1. 在全新 Application 中请求 Parent；Child 先请求构造依赖 B，B 完成构造后注入 parent，重新解析到尚未完成创建的 Child。
2. 另建全新 Application 从 B 请求：先完成 B 构造并注入 parent，再进入 Child 的构造依赖解析。

**结果**：

-   Parent 入口抛 `CO10013`，路径为 `Child{Parent} -c-> B -a-> Child{Parent}`；Child 构造 0 次，B 构造 1 次，init、start 均为 0；本批次没有业务单例入缓存。
-   X 从未创建；Parent 的构造依赖未被继承到 Child。
-   B 入口成功；`result.parent` 是 Child，`result.parent.b === result`；Child、B 构造、init、start 各一次，只缓存 B，X 未创建。

## 七、已有单例缓存和入口顺序

本模块有意在同一 Application 内按步骤连续请求；不同代码示例使用全新 Application。首次操作前业务缓存为空，各阶段计数分别记录，实例引用跨阶段保留。

### 场景 1-aa：先创建单例 B，再请求多例 Child

**背景**：Parent(P) 无依赖，Child(P) 通过字段依赖 B(S)，B 通过字段依赖 Parent；从 B 开始可以复用已构造的早期 B。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

**过程**：

1. 首次请求 B，得到 B₁；其 parent 为 Child₁，Child₁.b 指回 B₁。
2. 请求 Parent，保存 Child₂；继续请求 Parent，保存 Child₃。
3. 重新请求 B，检查返回对象与 B₁ 的身份和 parent 字段。

**结果**：

-   四次请求均成功；Child₁、Child₂、Child₃ 两两不同，三个 Child.b 均为 B₁。
-   B₁.parent 始终指向 Child₁，获取 Child₂、Child₃ 不改变已缓存 B 的字段；最后返回的 B 仍为 B₁。
-   B 构造、init、start 各累计一次；Child 各累计三次；业务单例缓存只有 B。

### 场景 1-ca：先创建单例 B，再请求多例 Child

**背景**：Parent(P) 无依赖，Child(P) 通过构造函数依赖 B(S)，B 通过字段依赖 Parent；从 B 开始可以复用已构造的早期 B。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

**过程**：

1. 首次请求 B，得到 B₁；其 parent 为 Child₁，Child₁.b 指回 B₁。
2. 请求 Parent，保存 Child₂；继续请求 Parent，保存 Child₃。
3. 重新请求 B，检查返回对象与 B₁ 的身份和 parent 字段。

**结果**：

-   四次请求均成功；Child₁、Child₂、Child₃ 两两不同，三个 Child.b 均为 B₁。
-   B₁.parent 始终指向 Child₁，获取 Child₂、Child₃ 不改变已缓存 B 的字段；最后返回的 B 仍为 B₁。
-   B 构造、init、start 各累计一次；Child 各累计三次；业务单例缓存只有 B。

### 场景 2：多例入口失败后从单例入口成功创建

**背景**：Parent(P) 解析为 Child(P)，Child.b 字段依赖 B(S)，B.parent 字段依赖 Parent；请求入口决定回边命中多例还是已构造单例。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

**过程**：

1. 首次请求 Parent，回边重新请求正在创建的 Child，捕获异常。
2. 在同一 Application 请求 B，保存 B₁ 及其 parent=Child₁。
3. 继续请求 Parent，保存新的 Child₂。

**结果**：

-   首次抛 CO10013，路径 `Child{Parent} -a-> B -a-> Child{Parent}`；Child、B 构造各一次，init、start 为 0，B 未缓存。
-   第二次成功构造全新的 B₁、Child₁，`B₁.parent.b === B₁`；本阶段二者构造、init、start 各一次，缓存只有 B。
-   第三次成功创建 Child₂，Child₂ !== Child₁ 且 Child₂.b === B₁，B₁.parent 仍为 Child₁；本阶段只有 Child 构造、init、start 各一次。
-   失败批次的临时 B、创建标记未被后续请求复用。

### 场景 3：缓存单例不会重新注入其持有的多例

**背景**：Parent(S) 解析为 Child(S)，Child.b 字段依赖 B(P)，B.parent 字段依赖 Parent。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

**过程**：

1. 首次请求 Parent，成功取得 Child₁，保存其 b=B₁。
2. 依次请求 Child、Parent 的注册 id，保存返回对象。
3. 独立请求 B 两次，分别保存 B₂、B₃。

**结果**：

-   前三个入口返回同一个 Child₁，它的 b 始终为 B₁；第二、三次请求不增加生命周期计数。
-   B₁、B₂、B₃ 两两不同，三者 parent 均为 Child₁；Child₁.b 未被替换成 B₂ 或 B₃。
-   Child 构造、init、start 各累计一次；B 各累计三次；业务单例缓存只有 Child。

### 场景 4-ac：预热单例也受构造阶段限制

**背景**：Child(P) 通过字段依赖 B(S)，B 通过构造函数依赖已声明 Parent(P)，Parent 解析为 Child。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

**过程**：

1. 业务缓存为空时首次请求 B，尝试把该操作作为预热步骤。
2. B 等待构造依赖 Child；Child 请求 B 时，最外层 B 尚未执行构造函数体。

**结果**：

-   抛 CO10013，路径为 `B -c-> Child{Parent} -a-> B`；B 构造 0 次，Child 构造 1 次。
-   init、start 均为 0，没有业务单例缓存；预热操作未成功，后续测试不能假定已有 B。

### 场景 4-cc：预热单例也受构造阶段限制

**背景**：Child(P) 通过构造函数依赖 B(S)，B 通过构造函数依赖已声明 Parent(P)，Parent 解析为 Child。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    parent: Parent;

    constructor(parent: Parent) {
        this.parent = parent;
    }
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

**过程**：

1. 业务缓存为空时首次请求 B，尝试把该操作作为预热步骤。
2. B 等待构造依赖 Child；Child 请求 B 时，最外层 B 尚未执行构造函数体。

**结果**：

-   抛 CO10013，路径为 `B -c-> Child{Parent} -c-> B`；B 构造 0 次，Child 构造 0 次。
-   init、start 均为 0，没有业务单例缓存；预热操作未成功，后续测试不能假定已有 B。

## 八、多分支、异常清理和生命周期边界

本模块每段代码独立创建 Application；示例内需要预先缓存或重试时，严格执行列出的顺序。依赖图中的每个对象身份和缓存范围都单独断言。

### 场景 1：同次解析内多个同类型多例共享单例

**背景**：Child(P) 经 Left(P)、Right(P) 两个非递归分支分别依赖 D(P)，两个 D 的字段均依赖 Shared(S)。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Shared {}

@scope(SCOPE.Prototype)
@component()
class D {
    @autowired()
    shared: Shared;
}

@scope(SCOPE.Prototype)
@component()
class Left {
    @autowired()
    d: D;
}

@scope(SCOPE.Prototype)
@component()
class Right {
    @autowired()
    d: D;
}

@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    left: Left;

    @autowired()
    right: Right;
}
```

**过程**：

1. 首次请求 Parent，保存 Child₁ 及两个分支的 D。
2. 再次请求 Parent，保存 Child₂，检查新旧分支实例和 Shared 身份。

**结果**：

-   两个请求均成功，Child、Left、Right 均不跨请求复用；四个 D 两两不同，四个 D.shared 都是同一个 Shared。
-   Child、Left、Right 构造、init、start 各两次，D 各四次，Shared 各一次；业务单例缓存只有 Shared。
-   两个分支先后请求 D 不属于递归重入，不能报 CO10013。

### 场景 2：失败批次保留先前已缓存的单例

**背景**：Stable(S) 与循环图无关；Child(S) 构造依赖 B(P)，B.parent 字段依赖 Parent(S)；Other(P) 是无依赖组件。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Stable {}

@scope(SCOPE.Prototype)
@component()
class Other {}

@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    b: B;

    constructor(b: B) {
        super();
        this.b = b;
    }
}
```

**过程**：

1. 先请求 Stable，保存 stable₁，确认其进入业务缓存。
2. 请求 Parent，捕获 CO10013。
3. 再次请求 Stable，再连续两次请求 Other。

**结果**：

-   循环路径为 `Child{Parent} -c-> B -a-> Child{Parent}`；失败批次 Child 构造 0 次、B 构造 1 次，init、start 为 0，未提交 Child 单例。
-   第二次返回的 Stable 与 stable₁ 为同一对象，Stable 构造、init、start 总计各一次。
-   两次 Other 均成功且不同，构造、init、start 各两次；最终业务缓存只有 Stable。

### 场景 3：依赖 init 抛错后重试并提交单例

**背景**：无循环：Parent(P) 解析为 Child(P)，Child.b 字段依赖 B(S)；B.init 在 fail=true 时抛错；外部数组保留每次构造的对象用于比较。

**示例**：

```ts
let fail = true;
const children: unknown[] = [];
const dependencies: unknown[] = [];

@scope(SCOPE.Singleton)
@component()
class B {
    constructor() {
        dependencies.push(this);
    }

    init() {
        if (fail) {
            throw new Error('B.init failed');
        }
    }
}

@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;

    constructor() {
        super();
        children.push(this);
    }
}
```

**过程**：

1. fail=true 时请求 Parent，保存失败批次构造的 Child、B 引用。
2. 设置 fail=false，在同一 Application 请求 Parent，保存 child₂。
3. 继续请求 Parent，保存 child₃，并检查 B 是否复用。

**结果**：

-   第一次抛 B.init failed；Child、B 构造各一次，B.init 进入后抛错，Child.init 未执行，整个批次 start 为 0，B 未提交缓存。
-   第二次创建的 Child、B 都与失败批次不同，构造、init、start 各一次；仅缓存 B。
-   第三次创建全新 Child，child₃ !== child₂，child₃.b === child₂.b；本阶段仅 Child 构造、init、start 各一次，B 生命周期不增加。
-   不要求撤销失败 init 已产生的外部副作用；失败的 B 不能成为后续缓存对象。

### 场景 4：Parent(S) / Child(P) / B(S)，实际 scope 决定回边

**背景**：Child(P) -a-> B；B(S) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。请求前分别解析 Parent、Child 和 Parent 的注册 id，确认指向同一个实际 Child 定义；该检查不创建实例。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Parent {}

@scope(SCOPE.Singleton)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child{Parent} -a-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；再次解析 Parent → Child，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `Child -a-> B -a-> Child{Parent}`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；Child 完成构造，再注入字段；回到已完成构造的 B(S)，取得本批次早期实例。

**结果**：

-   成功返回 B；`result.parent.b === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 B。
-   再次通过 B 获取时返回原来的 B，其持有的多例身份不变，所有构造与生命周期计数不增加。

### 场景 4：Parent(P) / Child(S) / B(P)，实际 scope 决定回边

**背景**：Child(S) -a-> B；B(P) -a-> Parent。每个入口是独立冷启动测试，按代码顺序声明全部组件。请求前分别解析 Parent、Child 和 Parent 的注册 id，确认指向同一个实际 Child 定义；该检查不创建实例。

**示例**：

```ts
@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class B {
    @autowired()
    parent: Parent;
}

@scope(SCOPE.Singleton)
@component()
class Child extends Parent {
    @autowired()
    b: B;
}
```

#### 从 Parent 请求

**过程**：调用 `application.getComponent(Parent)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Parent 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 Child 请求

**过程**：调用 `application.getComponent(Child)`；Child 完成构造，再注入字段；B 完成构造，再注入字段；回到已完成构造的 Child(S)，取得本批次早期实例。

**结果**：

-   成功返回 Child；`result.b.parent === result`，回边指向入口实例。
-   构造次数为 Child=1、B=1；每个实际实例 init、start 各一次；业务单例缓存仅包含 Child。
-   再次通过 Child 获取时返回原来的 Child，其持有的多例身份不变，所有构造与生命周期计数不增加。

#### 从 B 请求

**过程**：调用 `application.getComponent(B)`；B 完成构造，再注入字段；Child 完成构造，再注入字段；再次解析 B → B，因多例仍处于创建过程而抛 CO10013。

**结果**：

-   抛出 `CO10013`，路径为 `B -a-> Child{Parent} -a-> B`；没有返回半初始化对象。
-   构造次数为 Child=1、B=1；所有节点 init、start 次数均为 0；本批次没有业务单例入缓存。
-   不执行重复目标的第二次构造，不以无限递归或栈溢出结束。

### 场景 5：生命周期内的嵌套请求检查多例创建状态（待实现）

**背景**：Parent(P) 解析为 Child(P)，Child.stable 字段依赖 Stable(S)，Child.init 主动重新请求 Parent；源码声明的注入图没有环。该场景当前受 getComponents 重入影响：dependencyGraph 在 getComponents 内部创建，重入会拿到另一张图、丢失外层创建链路，检查失效。

**示例**：

```ts
@scope(SCOPE.Singleton)
@component()
class Stable {}

@scope(SCOPE.Prototype)
@component()
class Parent {}

@scope(SCOPE.Prototype)
@component()
class Child extends Parent {
    @autowired()
    stable: Stable;

    init(application: Application) {
        application.getComponent(Parent);
    }
}
```

**过程**：

1. 首先成功请求 Stable，保存 stable₁ 并确认已缓存。
2. 请求 Parent，构造 Child 并取得 stable₁，进入 Child.init 后同步请求 Parent。
3. 嵌套请求应在第二次构造前报错（当前重入会新建 dependencyGraph、丢失外层创建链路，检查失效；需约束 getComponents 只能顺序调用，或把 dependencyGraph 提升为唯一实例）；捕获异常后再次请求 Stable。

**结果**：

-   目标预期为 CO10013，路径显示重复请求实际 Child；Child 构造一次，init 进入一次，start 为 0，第二个 Child 不创建。
-   Stable 仍返回 stable₁，构造、init、start 各累计一次；业务缓存只有 Stable，失败批次没有新增业务单例。
-   需先解决 getComponents 重入时 dependencyGraph 失效的问题（约束 getComponents 只能顺序调用，或把 dependencyGraph 提升为唯一实例）；此处为后续测试预期。

## 用例落地检查

-   每个 scope / 注入方式组合与指定入口分别落实为独立测试；章节开头的公共准备适用于该章节所有代码示例。
-   按各用例给出的请求顺序断言对象身份、实际依赖值、构造与生命周期次数、缓存、错误路径及失败后恢复；不能用其他测试已创建的单例作为隐含前置条件。
-   undefined 场景检查真实编译转换结果；真实循环场景必须确认每条注入依赖都有效，防止依赖丢失导致错误通过。
-   init 嵌套请求用例保留待实现状态；文档目标预期与已执行测试结果分开记录。
