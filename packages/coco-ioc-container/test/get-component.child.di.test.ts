describe('getComponent 实例化唯一子类时的依赖注入', () => {
    let Application;
    let application;
    let cocoMvc;
    let component;
    let autowired;
    let qualifier;
    let constructorInject; // TODO 这应该也需要插件覆盖到
    let consoleErrorSpy;
    let consoleWarnSpy;

    beforeEach(async () => {
        consoleErrorSpy = jest.spyOn(console, 'error');
        consoleErrorSpy.mockImplementation(() => {});
        consoleWarnSpy = jest.spyOn(console, 'warn');
        consoleWarnSpy.mockImplementation(() => {});
        cocoMvc = await import('@cocojs/mvc');
        Application = cocoMvc.Application;
        component = cocoMvc.component;
        autowired = cocoMvc.autowired;
        qualifier = cocoMvc.qualifier;
        constructorInject = cocoMvc.constructorInject;
        application = new Application();
        cocoMvc.registerMvcApi(application);
    });

    afterEach(() => {
        cocoMvc.cleanCache();
        cocoMvc.unregisterMvcApi();
        application.destructor();
        jest.resetModules();
        consoleErrorSpy.mockRestore();
        consoleWarnSpy.mockRestore();
    });

    describe('一、父子类别名形成自循环', () => {
        test('场景 1：子类通过构造函数依赖父类时，解析后按自身循环依赖处理', () => {
            @component()
            class Parent {}

            @component()
            class Child extends Parent {
                constructor(parent: Parent) {
                    super();
                }
            }

            application.start();

            expect(() => application.getComponent(Parent)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: Child{Parent} -c-> Child{Parent}'
            );
            expect(() => application.getComponent(Child)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: Child -c-> Child{Parent}'
            );
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
        });

        test('场景 2：子类通过 autowired 依赖父类时，解析后按自身注入处理', () => {
            @component()
            class Parent {}

            @component()
            class Child extends Parent {
                @autowired()
                parent: Parent;
            }

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.parent).toBe(undefined);
            expect(application.getComponent(Child)).toBe(child);
            expect(consoleErrorSpy).toHaveBeenCalledWith(
                'CO10012：%s 类 %s 字段不能使用autowired注入自身，字段置为undefined',
                'Child',
                'parent'
            );
        });

        test('场景 3：子类构造函数的自身依赖在装饰器转换后为 undefined', () => {
            let injectedChild: Child | undefined;

            @component()
            class Parent {}

            @component()
            class Child extends Parent {
                constructor(child: Child) {
                    super();
                    injectedChild = child;
                }
            }

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(injectedChild).toBe(undefined);
            expect(application.getComponent(Child)).toBe(child);
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
        });

        test('场景 4：子类通过 autowired 直接依赖自身时，转换后赋值 undefined', () => {
            @component()
            class Parent {}

            @component()
            class Child extends Parent {
                @autowired()
                child: Child;
            }

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.child).toBe(undefined);
            expect(application.getComponent(Child)).toBe(child);
            expect(consoleErrorSpy).not.toHaveBeenCalled();
        });
    });

    describe('二、两个组件直接循环', () => {
        test('场景 1：Child 通过构造函数依赖 B，B 通过构造函数依赖 Parent 时，抛出循环依赖异常', () => {
            @component()
            class Parent {}

            @component()
            class B {
                constructor(parent: Parent) {}
            }

            @component()
            class Child extends Parent {
                constructor(b: B) {
                    super();
                }
            }

            application.start();

            expect(() => application.getComponent(Parent)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: Child{Parent} -c-> B -c-> Child{Parent}'
            );
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
        });

        test('场景 2：Child 通过构造函数依赖 B，B 通过 autowired 依赖 Parent 时，抛出循环依赖异常', () => {
            @component()
            class Parent {}

            @component()
            class B {
                @autowired()
                parent: Parent;
            }

            @component()
            class Child extends Parent {
                constructor(b: B) {
                    super();
                }
            }

            application.start();

            expect(() => application.getComponent(Parent)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: Child{Parent} -c-> B -a-> Child{Parent}'
            );
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
        });

        test('场景 3：Child 通过 autowired 依赖 B，B 通过构造函数依赖 Parent 时，正常实例化并闭环', () => {
            let injectedParent: Parent | undefined;

            @component()
            class Parent {}

            @component()
            class B {
                constructor(parent: Parent) {
                    injectedParent = parent;
                }
            }

            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.b).toBeInstanceOf(B);
            expect(injectedParent).toBe(child);
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
        });

        test('场景 4：Child 与 B 均通过 autowired 依赖时，成功闭环', () => {
            @component()
            class Parent {}

            @component()
            class B {
                @autowired()
                parent: Parent;
            }

            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.b).toBeInstanceOf(B);
            expect(child.b.parent).toBe(child);
        });
    });

    describe('三、三个组件间接循环', () => {
        test('场景 1：Child、B、C 均通过构造函数依赖时，抛出循环依赖异常', () => {
            @component()
            class Parent {}

            @component()
            class C {
                constructor(parent: Parent) {}
            }

            @component()
            class B {
                constructor(c: C) {}
            }

            @component()
            class Child extends Parent {
                constructor(b: B) {
                    super();
                }
            }

            application.start();

            expect(() => application.getComponent(Parent)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: Child{Parent} -c-> B -c-> C -c-> Child{Parent}'
            );
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
            expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(false);
        });

        test('场景 2：Child、B 通过构造函数依赖，C 通过 autowired 依赖时，抛出循环依赖异常', () => {
            @component()
            class Parent {}

            @component()
            class C {
                @autowired()
                parent: Parent;
            }

            @component()
            class B {
                constructor(c: C) {}
            }

            @component()
            class Child extends Parent {
                constructor(b: B) {
                    super();
                }
            }

            application.start();

            expect(() => application.getComponent(Parent)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: Child{Parent} -c-> B -c-> C -a-> Child{Parent}'
            );
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
            expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(false);
        });

        test('场景 3：Child 通过构造函数依赖，B 通过 autowired 依赖，C 通过构造函数依赖时，抛出循环依赖异常', () => {
            @component()
            class Parent {}

            @component()
            class C {
                constructor(parent: Parent) {}
            }

            @component()
            class B {
                @autowired()
                c: C;
            }

            @component()
            class Child extends Parent {
                constructor(b: B) {
                    super();
                }
            }

            application.start();

            expect(() => application.getComponent(Parent)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: Child{Parent} -c-> B -a-> C -c-> Child{Parent}'
            );
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
            expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(false);
        });

        test('场景 4：Child 通过构造函数依赖，B、C 通过 autowired 依赖时，抛出循环依赖异常', () => {
            @component()
            class Parent {}

            @component()
            class C {
                @autowired()
                parent: Parent;
            }

            @component()
            class B {
                @autowired()
                c: C;
            }

            @component()
            class Child extends Parent {
                constructor(b: B) {
                    super();
                }
            }

            application.start();

            expect(() => application.getComponent(Parent)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: Child{Parent} -c-> B -a-> C -a-> Child{Parent}'
            );
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
            expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(false);
        });

        test('场景 5：Child 通过 autowired 依赖，B、C 通过构造函数依赖时，正常实例化并闭环', () => {
            let injectedC: C | undefined;
            let injectedParent: Parent | undefined;

            @component()
            class Parent {}

            @component()
            class C {
                constructor(parent: Parent) {
                    injectedParent = parent;
                }
            }

            @component()
            class B {
                constructor(c: C) {
                    injectedC = c;
                }
            }

            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.b).toBeInstanceOf(B);
            expect(injectedC).toBeInstanceOf(C);
            expect(injectedParent).toBe(child);
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
            expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(true);
        });

        test('场景 6：Child 通过 autowired 依赖，B 通过构造函数依赖，C 通过 autowired 依赖时，正常实例化并闭环', () => {
            let injectedC: C | undefined;

            @component()
            class Parent {}

            @component()
            class C {
                @autowired()
                parent: Parent;
            }

            @component()
            class B {
                constructor(c: C) {
                    injectedC = c;
                }
            }

            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.b).toBeInstanceOf(B);
            expect(injectedC).toBeInstanceOf(C);
            expect(injectedC.parent).toBe(child);
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
            expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(true);
        });

        test('场景 7：Child、B 通过 autowired 依赖，C 通过构造函数依赖时，正常实例化并闭环', () => {
            let injectedParent: Parent | undefined;

            @component()
            class Parent {}

            @component()
            class C {
                constructor(parent: Parent) {
                    injectedParent = parent;
                }
            }

            @component()
            class B {
                @autowired()
                c: C;
            }

            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.b).toBeInstanceOf(B);
            expect(child.b.c).toBeInstanceOf(C);
            expect(injectedParent).toBe(child);
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
            expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(true);
        });

        test('场景 8：Child、B、C 均通过 autowired 依赖时，正常实例化并闭环', () => {
            @component()
            class Parent {}

            @component()
            class C {
                @autowired()
                parent: Parent;
            }

            @component()
            class B {
                @autowired()
                c: C;
            }

            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.b).toBeInstanceOf(B);
            expect(child.b.c).toBeInstanceOf(C);
            expect(child.b.c.parent).toBe(child);
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
            expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
            expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(true);
        });
    });

    describe('四、循环中多个节点都有唯一子类', () => {
        describe('两边都引用父类', () => {
            test('ChildA、ChildB 均通过 autowired 依赖父类时，成功闭环', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    @autowired()
                    childB: ParentB;
                }

                @component()
                class ChildB extends ParentB {
                    @autowired()
                    childA: ParentA;
                }

                application.start();

                const childA = application.getComponent(ParentA);
                expect(childA).toBeInstanceOf(ChildA);
                expect(childA.childB).toBeInstanceOf(ChildB);
                expect(childA.childB.childA).toBe(childA);
            });

            test('ChildA 通过构造函数、ChildB 通过 autowired 依赖父类时，抛出循环依赖异常', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    childB: ParentB;

                    constructor(childB: ParentB) {
                        super();
                        this.childB = childB;
                    }
                }

                @component()
                class ChildB extends ParentB {
                    @autowired()
                    childA: ParentA;
                }

                application.start();

                expect(() => application.getComponent(ParentA)).toThrow(
                    'CO10013：实例化组件失败，存在循环依赖: ChildA{ParentA} -c-> ChildB{ParentB} -a-> ChildA{ParentA}'
                );
                expect(application.iocComponentFactory.singletonInstances.has(ChildA)).toBe(false);
                expect(application.iocComponentFactory.singletonInstances.has(ChildB)).toBe(false);
            });

            test('ChildA 通过 autowired、ChildB 通过构造函数依赖父类时，成功闭环', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    @autowired()
                    childB: ParentB;
                }

                @component()
                class ChildB extends ParentB {
                    childA: ParentA;

                    constructor(childA: ParentA) {
                        super();
                        this.childA = childA;
                    }
                }

                application.start();

                const childA = application.getComponent(ParentA);
                expect(childA).toBeInstanceOf(ChildA);
                expect(childA.childB).toBeInstanceOf(ChildB);
                expect(childA.childB.childA).toBe(childA);
            });

            test('ChildA、ChildB 均通过构造函数依赖父类时，抛出循环依赖异常', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    childB: ParentB;

                    constructor(childB: ParentB) {
                        super();
                        this.childB = childB;
                    }
                }

                @component()
                class ChildB extends ParentB {
                    childA: ParentA;

                    constructor(childA: ParentA) {
                        super();
                        this.childA = childA;
                    }
                }

                application.start();

                expect(() => application.getComponent(ParentA)).toThrow(
                    'CO10013：实例化组件失败，存在循环依赖: ChildA{ParentA} -c-> ChildB{ParentB} -c-> ChildA{ParentA}'
                );
                expect(application.iocComponentFactory.singletonInstances.has(ChildA)).toBe(false);
                expect(application.iocComponentFactory.singletonInstances.has(ChildB)).toBe(false);
            });
        });

        describe('第一边引用实际子类', () => {
            test('ChildA、ChildB 均通过 autowired 注入时，成功闭环', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildB extends ParentB {
                    @autowired()
                    childA: ParentA;
                }

                @component()
                class ChildA extends ParentA {
                    @autowired()
                    childB: ChildB;
                }

                application.start();

                const childA = application.getComponent(ParentA);
                expect(childA).toBeInstanceOf(ChildA);
                expect(childA.childB).toBeInstanceOf(ChildB);
                expect(childA.childB.childA).toBe(childA);
            });

            test('ChildA 通过构造函数、ChildB 通过 autowired 注入时，抛出循环依赖异常', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildB extends ParentB {
                    @autowired()
                    childA: ParentA;
                }

                @component()
                class ChildA extends ParentA {
                    childB: ChildB;

                    constructor(childB: ChildB) {
                        super();
                        this.childB = childB;
                    }
                }

                application.start();

                expect(() => application.getComponent(ParentA)).toThrow(
                    'CO10013：实例化组件失败，存在循环依赖: ChildA{ParentA} -c-> ChildB -a-> ChildA{ParentA}'
                );
                expect(application.iocComponentFactory.singletonInstances.has(ChildA)).toBe(false);
                expect(application.iocComponentFactory.singletonInstances.has(ChildB)).toBe(false);
            });

            test('ChildA 通过 autowired、ChildB 通过构造函数注入时，成功闭环', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildB extends ParentB {
                    childA: ParentA;

                    constructor(childA: ParentA) {
                        super();
                        this.childA = childA;
                    }
                }

                @component()
                class ChildA extends ParentA {
                    @autowired()
                    childB: ChildB;
                }

                application.start();

                const childA = application.getComponent(ParentA);
                expect(childA).toBeInstanceOf(ChildA);
                expect(childA.childB).toBeInstanceOf(ChildB);
                expect(childA.childB.childA).toBe(childA);
            });

            test('ChildA、ChildB 均通过构造函数注入时，抛出循环依赖异常', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildB extends ParentB {
                    childA: ParentA;

                    constructor(childA: ParentA) {
                        super();
                        this.childA = childA;
                    }
                }

                @component()
                class ChildA extends ParentA {
                    childB: ChildB;

                    constructor(childB: ChildB) {
                        super();
                        this.childB = childB;
                    }
                }

                application.start();

                expect(() => application.getComponent(ParentA)).toThrow(
                    'CO10013：实例化组件失败，存在循环依赖: ChildA{ParentA} -c-> ChildB -c-> ChildA{ParentA}'
                );
                expect(application.iocComponentFactory.singletonInstances.has(ChildA)).toBe(false);
                expect(application.iocComponentFactory.singletonInstances.has(ChildB)).toBe(false);
            });
        });

        describe('第二边引用实际子类', () => {
            test('ChildA、ChildB 均通过 autowired 注入时，成功闭环', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    @autowired()
                    childB: ParentB;
                }

                @component()
                class ChildB extends ParentB {
                    @autowired()
                    childA: ChildA;
                }

                application.start();

                const childA = application.getComponent(ParentA);
                expect(childA).toBeInstanceOf(ChildA);
                expect(childA.childB).toBeInstanceOf(ChildB);
                expect(childA.childB.childA).toBe(childA);
            });

            test('ChildA 通过构造函数、ChildB 通过 autowired 注入时，抛出循环依赖异常', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    childB: ParentB;

                    constructor(childB: ParentB) {
                        super();
                        this.childB = childB;
                    }
                }

                @component()
                class ChildB extends ParentB {
                    @autowired()
                    childA: ChildA;
                }

                application.start();

                expect(() => application.getComponent(ParentA)).toThrow(
                    'CO10013：实例化组件失败，存在循环依赖: ChildA{ParentA} -c-> ChildB{ParentB} -a-> ChildA'
                );
                expect(application.iocComponentFactory.singletonInstances.has(ChildA)).toBe(false);
                expect(application.iocComponentFactory.singletonInstances.has(ChildB)).toBe(false);
            });

            test('ChildA 通过 autowired、ChildB 通过构造函数注入时，成功闭环', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    @autowired()
                    childB: ParentB;
                }

                @component()
                class ChildB extends ParentB {
                    childA: ChildA;

                    constructor(childA: ChildA) {
                        super();
                        this.childA = childA;
                    }
                }

                application.start();

                const childA = application.getComponent(ParentA);
                expect(childA).toBeInstanceOf(ChildA);
                expect(childA.childB).toBeInstanceOf(ChildB);
                expect(childA.childB.childA).toBe(childA);
            });

            test('ChildA、ChildB 均通过构造函数注入时，抛出循环依赖异常', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    childB: ParentB;

                    constructor(childB: ParentB) {
                        super();
                        this.childB = childB;
                    }
                }

                @component()
                class ChildB extends ParentB {
                    childA: ChildA;

                    constructor(childA: ChildA) {
                        super();
                        this.childA = childA;
                    }
                }

                application.start();

                expect(() => application.getComponent(ParentA)).toThrow(
                    'CO10013：实例化组件失败，存在循环依赖: ChildA{ParentA} -c-> ChildB{ParentB} -c-> ChildA'
                );
                expect(application.iocComponentFactory.singletonInstances.has(ChildA)).toBe(false);
                expect(application.iocComponentFactory.singletonInstances.has(ChildB)).toBe(false);
            });
        });

        describe('两边都引用实际子类', () => {
            test('ChildA、ChildB 均通过 autowired 注入时，ChildA 对后声明 ChildB 的依赖为 undefined', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    @autowired()
                    childB: ChildB;
                }

                @component()
                class ChildB extends ParentB {
                    @autowired()
                    childA: ChildA;
                }

                application.start();

                const childA = application.getComponent(ParentA);
                expect(childA).toBeInstanceOf(ChildA);
                expect(childA.childB).toBe(undefined);
                expect(application.iocComponentFactory.singletonInstances.has(ChildA)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(ChildB)).toBe(false);
            });

            test('ChildA 通过构造函数、ChildB 通过 autowired 注入时，ChildA 对后声明 ChildB 的依赖为 undefined', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    childB: ChildB;

                    constructor(childB: ChildB) {
                        super();
                        this.childB = childB;
                    }
                }

                @component()
                class ChildB extends ParentB {
                    @autowired()
                    childA: ChildA;
                }

                application.start();

                const childA = application.getComponent(ParentA);
                expect(childA).toBeInstanceOf(ChildA);
                expect(childA.childB).toBe(undefined);
                expect(application.iocComponentFactory.singletonInstances.has(ChildA)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(ChildB)).toBe(false);
            });

            test('ChildA 通过 autowired、ChildB 通过构造函数注入时，ChildA 对后声明 ChildB 的依赖为 undefined', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    @autowired()
                    childB: ChildB;
                }

                @component()
                class ChildB extends ParentB {
                    childA: ChildA;

                    constructor(childA: ChildA) {
                        super();
                        this.childA = childA;
                    }
                }

                application.start();

                const childA = application.getComponent(ParentA);
                expect(childA).toBeInstanceOf(ChildA);
                expect(childA.childB).toBe(undefined);
                expect(application.iocComponentFactory.singletonInstances.has(ChildA)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(ChildB)).toBe(false);
            });

            test('ChildA、ChildB 均通过构造函数注入时，ChildA 对后声明 ChildB 的依赖为 undefined', () => {
                @component()
                class ParentA {}

                @component()
                class ParentB {}

                @component()
                class ChildA extends ParentA {
                    childB: ChildB;

                    constructor(childB: ChildB) {
                        super();
                        this.childB = childB;
                    }
                }

                @component()
                class ChildB extends ParentB {
                    childA: ChildA;

                    constructor(childA: ChildA) {
                        super();
                        this.childA = childA;
                    }
                }

                application.start();

                const childA = application.getComponent(ParentA);
                expect(childA).toBeInstanceOf(ChildA);
                expect(childA.childB).toBe(undefined);
                expect(application.iocComponentFactory.singletonInstances.has(ChildA)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(ChildB)).toBe(false);
            });
        });
    });

    describe('五、循环由唯一子类引入', () => {
        describe('回边引用 Parent', () => {
            test('Child、B 均通过 autowired 注入时，成功闭环', () => {
                @component()
                class Parent {}

                @component()
                class B {
                    @autowired()
                    parent: Parent;
                }

                @component()
                class Child extends Parent {
                    @autowired()
                    b: B;
                }

                application.start();

                const child = application.getComponent(Parent);
                expect(child).toBeInstanceOf(Child);
                expect(child.b).toBeInstanceOf(B);
                expect(child.b.parent).toBe(child);
            });

            test('Child 通过构造函数、B 通过 autowired 注入时，抛出循环依赖异常', () => {
                @component()
                class Parent {}

                @component()
                class B {
                    @autowired()
                    parent: Parent;
                }

                @component()
                class Child extends Parent {
                    b: B;

                    constructor(b: B) {
                        super();
                        this.b = b;
                    }
                }

                application.start();

                expect(() => application.getComponent(Parent)).toThrow(
                    'CO10013：实例化组件失败，存在循环依赖: Child{Parent} -c-> B -a-> Child{Parent}'
                );
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
                expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
            });

            test('Child 通过 autowired、B 通过构造函数注入时，成功闭环', () => {
                @component()
                class Parent {}

                @component()
                class B {
                    parent: Parent;

                    constructor(parent: Parent) {
                        this.parent = parent;
                    }
                }

                @component()
                class Child extends Parent {
                    @autowired()
                    b: B;
                }

                application.start();

                const child = application.getComponent(Parent);
                expect(child).toBeInstanceOf(Child);
                expect(child.b).toBeInstanceOf(B);
                expect(child.b.parent).toBe(child);
            });

            test('Child、B 均通过构造函数注入时，抛出循环依赖异常', () => {
                @component()
                class Parent {}

                @component()
                class B {
                    parent: Parent;

                    constructor(parent: Parent) {
                        this.parent = parent;
                    }
                }

                @component()
                class Child extends Parent {
                    b: B;

                    constructor(b: B) {
                        super();
                        this.b = b;
                    }
                }

                application.start();

                expect(() => application.getComponent(Parent)).toThrow(
                    'CO10013：实例化组件失败，存在循环依赖: Child{Parent} -c-> B -c-> Child{Parent}'
                );
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
                expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
            });
        });

        describe('回边直接引用 Child', () => {
            test('Child、B 均通过 autowired 注入时，B 对后声明 Child 的依赖为 undefined', () => {
                @component()
                class Parent {}

                @component()
                class B {
                    @autowired()
                    child: Child;
                }

                @component()
                class Child extends Parent {
                    @autowired()
                    b: B;
                }

                application.start();

                const child = application.getComponent(Parent);
                expect(child).toBeInstanceOf(Child);
                expect(child.b).toBeInstanceOf(B);
                expect(child.b.child).toBe(undefined);
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
            });

            test('Child 通过构造函数、B 通过 autowired 注入时，B 对后声明 Child 的依赖为 undefined', () => {
                @component()
                class Parent {}

                @component()
                class B {
                    @autowired()
                    child: Child;
                }

                @component()
                class Child extends Parent {
                    b: B;

                    constructor(b: B) {
                        super();
                        this.b = b;
                    }
                }

                application.start();

                const child = application.getComponent(Parent);
                expect(child).toBeInstanceOf(Child);
                expect(child.b).toBeInstanceOf(B);
                expect(child.b.child).toBe(undefined);
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
            });

            test('Child 通过 autowired、B 通过构造函数注入时，B 对后声明 Child 的依赖为 undefined', () => {
                @component()
                class Parent {}

                @component()
                class B {
                    child: Child;

                    constructor(child: Child) {
                        this.child = child;
                    }
                }

                @component()
                class Child extends Parent {
                    @autowired()
                    b: B;
                }

                application.start();

                const child = application.getComponent(Parent);
                expect(child).toBeInstanceOf(Child);
                expect(child.b).toBeInstanceOf(B);
                expect(child.b.child).toBe(undefined);
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
            });

            test('Child、B 均通过构造函数注入时，B 对后声明 Child 的依赖为 undefined', () => {
                @component()
                class Parent {}

                @component()
                class B {
                    child: Child;

                    constructor(child: Child) {
                        this.child = child;
                    }
                }

                @component()
                class Child extends Parent {
                    b: B;

                    constructor(b: B) {
                        super();
                        this.b = b;
                    }
                }

                application.start();

                const child = application.getComponent(Parent);
                expect(child).toBeInstanceOf(Child);
                expect(child.b).toBeInstanceOf(B);
                expect(child.b.child).toBe(undefined);
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
            });
        });
    });

    describe('六、子类替换后父类依赖的处理', () => {
        test('父类字段参与注入，但 B 引用尚未声明的 Parent 时得到 undefined', () => {
            @component()
            class B {
                @autowired()
                parent: Parent;
            }

            @component()
            class Parent {
                @autowired()
                b: B;
            }

            @component()
            class Child extends Parent {}

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.b).toBeInstanceOf(B);
            expect(child.b.parent).toBe(undefined);
        });

        test('B 的构造函数引用尚未声明的 Parent 时得到 undefined', () => {
            @component()
            class B {
                parent: Parent;

                constructor(parent: Parent) {
                    this.parent = parent;
                }
            }

            @component()
            class Parent {
                @autowired()
                b: B;
            }

            @component()
            class Child extends Parent {}

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.b).toBeInstanceOf(B);
            expect(child.b.parent).toBe(undefined);
        });

        test('已注册父类和子类的 autowired 字段按继承顺序注入', () => {
            const order: string[] = [];

            @component()
            class A {
                constructor() {
                    order.push('A');
                }
            }

            @component()
            class B {
                constructor() {
                    order.push('B');
                }
            }

            @component()
            class Parent {
                @autowired()
                a: A;
            }

            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            application.start();
            order.length = 0;

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.a).toBeInstanceOf(A);
            expect(child.b).toBeInstanceOf(B);
            expect(order).toEqual(['A', 'B']);
            expect(application.metadataRepository.listFieldByMetadataCls(Parent, cocoMvc.Autowired)).toEqual(['a']);
            expect(application.metadataRepository.listFieldByMetadataCls(Child, cocoMvc.Autowired)).toEqual(['b']);
        });

        test('继承的 autowired 字段使用父类自己的 qualifier', () => {
            @component()
            class Service {}

            @component()
            class ServiceA extends Service {}

            @component()
            class ServiceB extends Service {}

            @component()
            class Parent {
                @qualifier('ServiceB')
                @autowired()
                service: Service;
            }

            @component()
            class Child extends Parent {}

            application.start();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.service).toBeInstanceOf(ServiceB);
        });

        test('遇到未注册中间父类后，不注入它和更上层父类的字段', () => {
            @component()
            class A {}

            @component()
            class B {}

            @component()
            class C {}

            @component()
            class Base {
                @autowired()
                a: A;
            }

            class Middle extends Base {
                @autowired()
                b: B;
            }

            @component()
            class Child extends Middle {
                @autowired()
                c: C;
            }

            application.start();

            const child = application.getComponent(Base);
            expect(child).toBeInstanceOf(Child);
            expect(child.a).toBe(undefined);
            expect(child.b).toBe(undefined);
            expect(child.c).toBeInstanceOf(C);
        });

        test('三层均注册时通过 qualifier 选择子类并注入三层字段', () => {
            @component()
            class A {}

            @component()
            class B {}

            @component()
            class C {}

            @component()
            class Base {
                @autowired()
                a: A;
            }

            @component()
            class Middle extends Base {
                @autowired()
                b: B;
            }

            @component()
            class Child extends Middle {
                @autowired()
                c: C;
            }

            application.start();

            const child = application.getComponent(Base, { qualifier: 'Child' });
            expect(child).toBeInstanceOf(Child);
            expect(child.a).toBeInstanceOf(A);
            expect(child.b).toBeInstanceOf(B);
            expect(child.c).toBeInstanceOf(C);
        });

        test('未注册祖先之前的已注册父类字段仍会注入', () => {
            @component()
            class A {}

            @component()
            class B {}

            @component()
            class C {}

            class Base {
                @autowired()
                a: A;
            }

            @component()
            class Middle extends Base {
                @autowired()
                b: B;
            }

            @component()
            class Child extends Middle {
                @autowired()
                c: C;
            }

            application.start();

            const child = application.getComponent(Middle);
            expect(child).toBeInstanceOf(Child);
            expect(child.a).toBe(undefined);
            expect(child.b).toBeInstanceOf(B);
            expect(child.c).toBeInstanceOf(C);
        });

        test('子类同名 autowired 字段覆盖父类字段和 qualifier', () => {
            @component()
            class Service {}

            @component()
            class ServiceA extends Service {}

            @component()
            class ServiceB extends Service {}

            @component()
            class Parent {
                @qualifier('ServiceA')
                @autowired()
                service: Service;
            }

            @component()
            class Child extends Parent {
                @qualifier('ServiceB')
                @autowired()
                service: Service;
            }

            application.start();

            const child = application.getComponent(Parent);
            expect(child.service).toBeInstanceOf(ServiceB);
        });

        test('父类有构造函数依赖而子类无构造函数时，不继承父类依赖', () => {
            let aCreated = 0;

            @component()
            class A {
                constructor() {
                    aCreated++;
                }
            }

            @component()
            class Parent {
                a: A;

                constructor(a: A) {
                    this.a = a;
                }
            }

            @component()
            class Child extends Parent {}

            application.start();
            aCreated = 0;

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.a).toBe(undefined);
            expect(aCreated).toBe(0);
        });

        test('子类自己的构造函数依赖形成回边时，仍抛出循环依赖异常', () => {
            let xCreated = 0;

            @component()
            class X {
                constructor() {
                    xCreated++;
                }
            }

            @component()
            class Parent {
                constructor(x: X) {}
            }

            @component()
            class B {
                @autowired()
                parent: Parent;
            }

            @component()
            class Child extends Parent {
                constructor(b: B) {
                    super(undefined);
                }
            }

            application.start();
            xCreated = 0;

            expect(() => application.getComponent(Parent)).toThrow('CO10013');
            expect(xCreated).toBe(0);
        });
    });
});
