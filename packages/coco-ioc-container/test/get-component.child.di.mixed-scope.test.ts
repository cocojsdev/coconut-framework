describe('getComponent 实例化唯一子类时的依赖注入：混合 scope', () => {
    let Application;
    let application;
    let cocoMvc;
    let component;
    let autowired;
    let constructorInject;
    let scope;
    let SCOPE;
    let consoleErrorSpy;
    let consoleWarnSpy;

    beforeEach(async () => {
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        cocoMvc = await import('@cocojs/mvc');
        Application = cocoMvc.Application;
        component = cocoMvc.component;
        autowired = cocoMvc.autowired;
        constructorInject = cocoMvc.constructorInject;
        scope = cocoMvc.scope;
        SCOPE = cocoMvc.SCOPE;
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

    // ========= 辅助函数 =========

    const constructed: string[] = [];
    const initialized: string[] = [];
    const started: string[] = [];

    class Tracked {
        constructor() {
            constructed.push(this.constructor.name);
        }

        init() {
            initialized.push(this.constructor.name);
        }

        start() {
            started.push(this.constructor.name);
        }
    }

    function startTracking() {
        application.start();
        constructed.length = 0;
        initialized.length = 0;
        started.length = 0;
    }

    function expectNoSingletons(...classes: any[]) {
        for (const cls of classes) {
            expect(application.iocComponentFactory.singletonInstances.has(cls)).toBe(false);
        }
    }

    function expectCycle(request: () => unknown, path: string, ...classes: any[]) {
        expect(request).toThrow(`CO10013：实例化组件失败，存在循环依赖: ${path}`);
        expect(new Set(constructed).size).toBe(constructed.length);
        expect(started).toEqual([]);
        expectNoSingletons(...classes);
    }

    function expectSuccess(...names: string[]) {
        expect(new Set(constructed).size).toBe(constructed.length);
        for (const calls of [initialized, started]) {
            expect([...calls].sort()).toEqual([...names].sort());
        }
    }

    // ========= 一、父子类别名与自身引用 =========

    describe('一、父子类别名与自身引用', () => {
        describe('Parent(S) / Child(P)', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> Child{Parent}'],
                ['Child', 'Child -c-> Child{Parent}'],
            ])('场景 1：构造函数依赖父类抛出 CO10013，从 %s 请求', (entry, path) => {
                @scope(SCOPE.Singleton)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    constructor(parent: Parent) {
                        super();
                    }
                }
                startTracking();
                const entries: any = { Parent, Child };
                expectCycle(() => application.getComponent(entries[entry]), path, Child);
            });

            test.each([
                ['Parent', 'Child{Parent} -a-> Child{Parent}'],
                ['Child', 'Child -a-> Child{Parent}'],
            ])('场景 2：字段依赖父类抛出 CO10013，从 %s 请求', (entry, path) => {
                @scope(SCOPE.Singleton)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired() parent: Parent;
                }
                startTracking();
                const entries: any = { Parent, Child };
                expectCycle(() => application.getComponent(entries[entry]), path, Child);
                expect(constructed).toEqual(['Child']);
            });

            test('场景 3：构造函数联合类型参数不自动注入（三个请求均成功）', () => {
                @scope(SCOPE.Singleton)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    child: Child | undefined;
                    constructor(child: Child | undefined) {
                        super();
                        this.child = child;
                    }
                }
                startTracking();
                const first = application.getComponent(Parent);
                const second = application.getComponent(Child);
                const third = application.getComponent(Parent);
                expect(first).toBeInstanceOf(Child);
                expect(second).toBeInstanceOf(Child);
                expect(third).toBeInstanceOf(Child);
                expect(first).not.toBe(second);
                expect(second).not.toBe(third);
                expect(first.child).toBeUndefined();
                expect(second.child).toBeUndefined();
                expect(constructed).toEqual(['Child', 'Child', 'Child']);
                expect(consoleErrorSpy).not.toHaveBeenCalled();
            });

            test('场景 4：autowired 直接引用当前类时抛出 CO10013', () => {
                @scope(SCOPE.Singleton)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired() child: Child;
                }
                startTracking();
                expectCycle(() => application.getComponent(Parent), 'Child{Parent} -a-> Child', Child);
            });
        });

        describe('Parent(P) / Child(S)', () => {
            test('场景 1：构造函数依赖父类时抛出 CO10013', () => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Singleton)
                @component()
                class Child extends Parent {
                    constructor(parent: Parent) {
                        super();
                    }
                }
                startTracking();
                expect(() => application.getComponent(Parent)).toThrow(
                    'CO10013：实例化组件失败，存在循环依赖: Child{Parent} -c-> Child{Parent}'
                );
                expect(() => application.getComponent(Child)).toThrow(
                    'CO10013：实例化组件失败，存在循环依赖: Child -c-> Child{Parent}'
                );
                expectNoSingletons(Child);
            });

            test('场景 2：字段依赖父类时，输出自注入诊断 CO10012，字段为 undefined', () => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Singleton)
                @component()
                class Child extends Parent {
                    @autowired() parent: Parent;
                }
                startTracking();
                const fromParent = application.getComponent(Parent);
                const fromChild = application.getComponent(Child);
                expect(fromParent).toBe(fromChild);
                expect(fromParent.parent).toBeUndefined();
                expect(constructed).toEqual(['Child']);
                expect(consoleErrorSpy).toHaveBeenCalledWith(
                    'CO10012：%s 类 %s 字段不能使用autowired注入自身，字段置为undefined',
                    'Child',
                    'parent'
                );
            });

            test('场景 3：构造函数直接引用当前类时抛出 CO10013', () => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Singleton)
                @component()
                class Child extends Parent {
                    child: Child;
                    constructor(child: Child) {
                        super();
                        this.child = child;
                    }
                }
                startTracking();
                expectCycle(() => application.getComponent(Parent), 'Child{Parent} -c-> Child', Child);
                expectCycle(() => application.getComponent(Child), 'Child -c-> Child', Child);
                expect(consoleErrorSpy).not.toHaveBeenCalled();
            });

            test('场景 4：autowired 直接引用当前类时输出 CO10012（单例缓存）', () => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Singleton)
                @component()
                class Child extends Parent {
                    @autowired() child: Child;
                }
                startTracking();
                const fromParent = application.getComponent(Parent);
                const fromChild = application.getComponent(Child);
                expect(fromParent).toBe(fromChild);
                expect(fromParent.child).toBeUndefined();
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                expect(consoleErrorSpy).toHaveBeenCalledWith(
                    'CO10012：%s 类 %s 字段不能使用autowired注入自身，字段置为undefined',
                    'Child',
                    'child'
                );
            });
        });
    });

    // ========= 二、两个组件直接循环 =========

    describe('二、两个组件直接循环', () => {
        // M2-01：Child(S) / B(P), cc
        describe('M2-01：Child(S) -c-> B(P); B(P) -c-> Parent', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> B -c-> Child{Parent}'],
                ['Child', 'Child -c-> B -c-> Child{Parent}'],
                ['B', 'B -c-> Child{Parent} -c-> B'],
            ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                @scope(SCOPE.Singleton)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Prototype)
                @component()
                class B extends Tracked {
                    parent: Parent;
                    constructor(parent: Parent) {
                        super();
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
                startTracking();
                const entries: any = { Parent, Child, B };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B);
            });
        });

        // M2-02：Child(S) / B(P), ca
        describe('M2-02：Child(S) -c-> B(P); B(P) -a-> Parent', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> B -a-> Child{Parent}'],
                ['Child', 'Child -c-> B -a-> Child{Parent}'],
                ['B', 'B -a-> Child{Parent} -c-> B'],
            ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                @scope(SCOPE.Singleton)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Prototype)
                @component()
                class B extends Tracked {
                    @autowired() parent: Parent;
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
                startTracking();
                const entries: any = { Parent, Child, B };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B);
            });
        });

        // M2-03：Child(S) / B(P), ac — Child autowired B(P), B 构造函数 Parent
        describe('M2-03：Child(S) -a-> B(P); B(P) -c-> Parent', () => {
            test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                @scope(SCOPE.Singleton)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Prototype)
                @component()
                class B extends Tracked {
                    parent: Parent;
                    constructor(parent: Parent) {
                        super();
                        this.parent = parent;
                    }
                }
                @scope(SCOPE.Singleton)
                @component()
                class Child extends Parent {
                    @autowired() b: B;
                }
                startTracking();
                const entries: any = { Parent, Child };
                const result = application.getComponent(entries[entry]);
                expect(result).toBeInstanceOf(Child);
                expect(result.b.parent).toBe(result);
                expectSuccess('Child', 'B');
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);

                const again = application.getComponent(entries[entry]);
                expect(again).toBe(result);
            });

            test('从 B 请求时抛出循环依赖', () => {
                @scope(SCOPE.Singleton)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Prototype)
                @component()
                class B extends Tracked {
                    parent: Parent;
                    constructor(parent: Parent) {
                        super();
                        this.parent = parent;
                    }
                }
                @scope(SCOPE.Singleton)
                @component()
                class Child extends Parent {
                    @autowired() b: B;
                }
                startTracking();
                expectCycle(() => application.getComponent(B), 'B -c-> Child{Parent} -a-> B', Child, B);
            });
        });

        // M2-04：Child(S) / B(P), aa
        describe('M2-04：Child(S) -a-> B(P); B(P) -a-> Parent', () => {
            test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                @scope(SCOPE.Singleton)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Prototype)
                @component()
                class B extends Tracked {
                    @autowired() parent: Parent;
                }
                @scope(SCOPE.Singleton)
                @component()
                class Child extends Parent {
                    @autowired() b: B;
                }
                startTracking();
                const entries: any = { Parent, Child };
                const result = application.getComponent(entries[entry]);
                expect(result.b.parent).toBe(result);
                expectSuccess('Child', 'B');
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
            });

            test('从 B 请求时抛出循环依赖', () => {
                @scope(SCOPE.Singleton)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Prototype)
                @component()
                class B extends Tracked {
                    @autowired() parent: Parent;
                }
                @scope(SCOPE.Singleton)
                @component()
                class Child extends Parent {
                    @autowired() b: B;
                }
                startTracking();
                expectCycle(() => application.getComponent(B), 'B -a-> Child{Parent} -a-> B', Child, B);
            });
        });

        // M2-05：Child(P) / B(S), cc
        describe('M2-05：Child(P) -c-> B(S); B(S) -c-> Parent', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> B -c-> Child{Parent}'],
                ['Child', 'Child -c-> B -c-> Child{Parent}'],
                ['B', 'B -c-> Child{Parent} -c-> B'],
            ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Singleton)
                @component()
                class B extends Tracked {
                    parent: Parent;
                    constructor(parent: Parent) {
                        super();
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
                startTracking();
                const entries: any = { Parent, Child, B };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B);
            });
        });

        // M2-06：Child(P) / B(S), ca — 从 B 成功闭环
        describe('M2-06：Child(P) -c-> B(S); B(S) -a-> Parent', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> B -a-> Child{Parent}'],
                ['Child', 'Child -c-> B -a-> Child{Parent}'],
            ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Singleton)
                @component()
                class B extends Tracked {
                    @autowired() parent: Parent;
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
                startTracking();
                const entries: any = { Parent, Child };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B);
            });

            test('从 B 请求时成功闭环', () => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Singleton)
                @component()
                class B extends Tracked {
                    @autowired() parent: Parent;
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
                startTracking();
                const result = application.getComponent(B);
                expect(result.parent.b).toBe(result);
                expectSuccess('B', 'Child');
                expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);

                const again = application.getComponent(B);
                expect(again).toBe(result);
            });
        });

        // M2-07：Child(P) / B(S), ac
        describe('M2-07：Child(P) -a-> B(S); B(S) -c-> Parent', () => {
            test.each([
                ['Parent', 'Child{Parent} -a-> B -c-> Child{Parent}'],
                ['Child', 'Child -a-> B -c-> Child{Parent}'],
                ['B', 'B -c-> Child{Parent} -a-> B'],
            ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Singleton)
                @component()
                class B extends Tracked {
                    parent: Parent;
                    constructor(parent: Parent) {
                        super();
                        this.parent = parent;
                    }
                }
                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired() b: B;
                }
                startTracking();
                const entries: any = { Parent, Child, B };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B);
            });
        });

        // M2-08：Child(P) / B(S), aa — 从 B 成功闭环
        describe('M2-08：Child(P) -a-> B(S); B(S) -a-> Parent', () => {
            test.each([
                ['Parent', 'Child{Parent} -a-> B -a-> Child{Parent}'],
                ['Child', 'Child -a-> B -a-> Child{Parent}'],
            ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Singleton)
                @component()
                class B extends Tracked {
                    @autowired() parent: Parent;
                }
                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired() b: B;
                }
                startTracking();
                const entries: any = { Parent, Child };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B);
            });

            test('从 B 请求时成功闭环', () => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}
                @scope(SCOPE.Singleton)
                @component()
                class B extends Tracked {
                    @autowired() parent: Parent;
                }
                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired() b: B;
                }
                startTracking();
                const result = application.getComponent(B);
                expect(result.parent.b).toBe(result);
                expectSuccess('B', 'Child');
                expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
                expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);

                const again = application.getComponent(B);
                expect(again).toBe(result);
            });
        });
    });

    // ========= 三、三个组件间接循环 =========

    describe('三、三个组件间接循环', () => {
        // ===== Child(S) / B(S) / C(P) =====

        describe('Child(S) / B(S) / C(P)', () => {
            describe('M3-01 ccc', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -c-> C -c-> Child{Parent}'],
                    ['Child', 'Child -c-> B -c-> C -c-> Child{Parent}'],
                    ['B', 'B -c-> C -c-> Child{Parent} -c-> B'],
                    ['C', 'C -c-> Child{Parent} -c-> B -c-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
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
                    startTracking();
                    const entries: any = { Parent, Child, B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-02 cca', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -c-> C -a-> Child{Parent}'],
                    ['Child', 'Child -c-> B -c-> C -a-> Child{Parent}'],
                    ['B', 'B -c-> C -a-> Child{Parent} -c-> B'],
                    ['C', 'C -a-> Child{Parent} -c-> B -c-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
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
                    startTracking();
                    const entries: any = { Parent, Child, B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-03 cac', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -a-> C -c-> Child{Parent}'],
                    ['Child', 'Child -c-> B -a-> C -c-> Child{Parent}'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    const entries: any = { Parent, Child };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
                test('从 B 请求时成功闭环', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    const result = application.getComponent(B);
                    expect(result.c.parent.b).toBe(result);
                    expectSuccess('B', 'C', 'Child');
                    expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
                    expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                    expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(false);
                });
                test('从 C 请求时抛出循环依赖', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    expectCycle(() => application.getComponent(C), 'C -c-> Child{Parent} -c-> B -a-> C', Child, B, C);
                });
            });

            describe('M3-04 caa', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -a-> C -a-> Child{Parent}'],
                    ['Child', 'Child -c-> B -a-> C -a-> Child{Parent}'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    const entries: any = { Parent, Child };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
                test('从 B 请求时成功闭环', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    const result = application.getComponent(B);
                    expect(result.c.parent.b).toBe(result);
                    expectSuccess('B', 'C', 'Child');
                    expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
                });
                test('从 C 请求时抛出循环依赖', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    expectCycle(() => application.getComponent(C), 'C -a-> Child{Parent} -c-> B -a-> C', Child, B, C);
                });
            });

            describe('M3-05 acc', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                    expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                    expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(true);
                    expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(false);
                });
                test.each([
                    ['B', 'B -c-> C -c-> Child{Parent} -a-> B'],
                    ['C', 'C -c-> Child{Parent} -a-> B -c-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-06 aca', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                });
                test.each([
                    ['B', 'B -c-> C -a-> Child{Parent} -a-> B'],
                    ['C', 'C -a-> Child{Parent} -a-> B -c-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-07 aac', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                });
                test('从 B 请求时成功闭环', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const result = application.getComponent(B);
                    expect(result.c.parent.b).toBe(result);
                    expectSuccess('B', 'C', 'Child');
                });
                test('从 C 请求时抛出循环依赖', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    expectCycle(() => application.getComponent(C), 'C -c-> Child{Parent} -a-> B -a-> C', Child, B, C);
                });
            });

            describe('M3-08 aaa', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                });
                test('从 B 请求时成功闭环', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const result = application.getComponent(B);
                    expect(result.c.parent.b).toBe(result);
                    expectSuccess('B', 'C', 'Child');
                });
                test('从 C 请求时抛出循环依赖', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    expectCycle(() => application.getComponent(C), 'C -a-> Child{Parent} -a-> B -a-> C', Child, B, C);
                });
            });
        });

        // ===== Child(S) / B(P) / C(S) =====

        describe('Child(S) / B(P) / C(S)', () => {
            describe('M3-09 ccc', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -c-> C -c-> Child{Parent}'],
                    ['Child', 'Child -c-> B -c-> C -c-> Child{Parent}'],
                    ['B', 'B -c-> C -c-> Child{Parent} -c-> B'],
                    ['C', 'C -c-> Child{Parent} -c-> B -c-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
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
                    startTracking();
                    const entries: any = { Parent, Child, B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-10 cca', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -c-> C -a-> Child{Parent}'],
                    ['Child', 'Child -c-> B -c-> C -a-> Child{Parent}'],
                    ['B', 'B -c-> C -a-> Child{Parent} -c-> B'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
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
                    startTracking();
                    const entries: any = { Parent, Child, B };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
                test('从 C 请求时成功闭环', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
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
                    startTracking();
                    const result = application.getComponent(C);
                    expect(result.parent.b.c).toBe(result);
                    expectSuccess('C', 'Child', 'B');
                    expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(true);
                    expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                    expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
                });
            });

            describe('M3-11 cac', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -a-> C -c-> Child{Parent}'],
                    ['Child', 'Child -c-> B -a-> C -c-> Child{Parent}'],
                    ['B', 'B -a-> C -c-> Child{Parent} -c-> B'],
                    ['C', 'C -c-> Child{Parent} -c-> B -a-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    const entries: any = { Parent, Child, B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-12 caa', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -a-> C -a-> Child{Parent}'],
                    ['Child', 'Child -c-> B -a-> C -a-> Child{Parent}'],
                    ['B', 'B -a-> C -a-> Child{Parent} -c-> B'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    const entries: any = { Parent, Child, B };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
                test('从 C 请求时成功闭环', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    const result = application.getComponent(C);
                    expect(result.parent.b.c).toBe(result);
                    expectSuccess('C', 'Child', 'B');
                    expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(true);
                });
            });

            describe('M3-13 acc', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                    expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                    expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(true);
                    expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
                });
                test.each([
                    ['B', 'B -c-> C -c-> Child{Parent} -a-> B'],
                    ['C', 'C -c-> Child{Parent} -a-> B -c-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-14 aca', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                });
                test('从 B 请求时抛出循环依赖', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    expectCycle(() => application.getComponent(B), 'B -c-> C -a-> Child{Parent} -a-> B', Child, B, C);
                });
                test('从 C 请求时成功闭环', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const result = application.getComponent(C);
                    expect(result.parent.b.c).toBe(result);
                    expectSuccess('C', 'Child', 'B');
                });
            });

            describe('M3-15 aac', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                });
                test.each([
                    ['B', 'B -a-> C -c-> Child{Parent} -a-> B'],
                    ['C', 'C -c-> Child{Parent} -a-> B -a-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-16 aaa', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                });
                test('从 B 请求时抛出循环依赖', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    expectCycle(() => application.getComponent(B), 'B -a-> C -a-> Child{Parent} -a-> B', Child, B, C);
                });
                test('从 C 请求时成功闭环', () => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Singleton)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const result = application.getComponent(C);
                    expect(result.parent.b.c).toBe(result);
                    expectSuccess('C', 'Child', 'B');
                });
            });
        });

        // ===== Child(S) / B(P) / C(P) =====

        describe('Child(S) / B(P) / C(P)', () => {
            describe('M3-17 ccc', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -c-> C -c-> Child{Parent}'],
                    ['Child', 'Child -c-> B -c-> C -c-> Child{Parent}'],
                    ['B', 'B -c-> C -c-> Child{Parent} -c-> B'],
                    ['C', 'C -c-> Child{Parent} -c-> B -c-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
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
                    startTracking();
                    const entries: any = { Parent, Child, B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-18 cca', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -c-> C -a-> Child{Parent}'],
                    ['Child', 'Child -c-> B -c-> C -a-> Child{Parent}'],
                    ['B', 'B -c-> C -a-> Child{Parent} -c-> B'],
                    ['C', 'C -a-> Child{Parent} -c-> B -c-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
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
                    startTracking();
                    const entries: any = { Parent, Child, B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-19 cac', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -a-> C -c-> Child{Parent}'],
                    ['Child', 'Child -c-> B -a-> C -c-> Child{Parent}'],
                    ['B', 'B -a-> C -c-> Child{Parent} -c-> B'],
                    ['C', 'C -c-> Child{Parent} -c-> B -a-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    const entries: any = { Parent, Child, B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-20 caa', () => {
                test.each([
                    ['Parent', 'Child{Parent} -c-> B -a-> C -a-> Child{Parent}'],
                    ['Child', 'Child -c-> B -a-> C -a-> Child{Parent}'],
                    ['B', 'B -a-> C -a-> Child{Parent} -c-> B'],
                    ['C', 'C -a-> Child{Parent} -c-> B -a-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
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
                    startTracking();
                    const entries: any = { Parent, Child, B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-21 acc', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                    expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(true);
                    expect(application.iocComponentFactory.singletonInstances.has(B)).toBe(false);
                    expect(application.iocComponentFactory.singletonInstances.has(C)).toBe(false);
                });
                test.each([
                    ['B', 'B -c-> C -c-> Child{Parent} -a-> B'],
                    ['C', 'C -c-> Child{Parent} -a-> B -c-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-22 aca', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                });
                test.each([
                    ['B', 'B -c-> C -a-> Child{Parent} -a-> B'],
                    ['C', 'C -a-> Child{Parent} -a-> B -c-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        @autowired() parent: Parent;
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        c: C;
                        constructor(c: C) {
                            super();
                            this.c = c;
                        }
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });

            describe('M3-23 aac', () => {
                test.each(['Parent', 'Child'])('从 %s 请求时成功闭环', (entry) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { Parent, Child };
                    const result = application.getComponent(entries[entry]);
                    expect(result.b.c.parent).toBe(result);
                    expectSuccess('Child', 'B', 'C');
                });
                test.each([
                    ['B', 'B -a-> C -c-> Child{Parent} -a-> B'],
                    ['C', 'C -c-> Child{Parent} -a-> B -a-> C'],
                ])('从 %s 请求时抛出循环依赖', (entry, path) => {
                    @scope(SCOPE.Singleton)
                    @component()
                    class Parent extends Tracked {}
                    @scope(SCOPE.Prototype)
                    @component()
                    class C extends Tracked {
                        parent: Parent;
                        constructor(parent: Parent) {
                            super();
                            this.parent = parent;
                        }
                    }
                    @scope(SCOPE.Prototype)
                    @component()
                    class B extends Tracked {
                        @autowired() c: C;
                    }
                    @scope(SCOPE.Singleton)
                    @component()
                    class Child extends Parent {
                        @autowired() b: B;
                    }
                    startTracking();
                    const entries: any = { B, C };
                    expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
                });
            });
        });
    });
});
