describe('getComponent 实例化唯一多例子类时的依赖注入', () => {
    let application;
    let cocoMvc;
    let component;
    let autowired;
    let constructorInject;
    let qualifier;
    let scope;
    let SCOPE;
    let consoleErrorSpy;
    let consoleWarnSpy;

    beforeEach(async () => {
        consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
        consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
        cocoMvc = await import('@cocojs/mvc');
        ({ component, autowired, constructorInject, qualifier, scope, SCOPE } = cocoMvc);
        application = new cocoMvc.Application();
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
        test.each(['Parent', 'Child'])('场景 1：从 %s 请求构造函数依赖父类的多例子类时抛出 CO10013', (entry) => {
            const construct = jest.fn();
            const start = jest.fn();

            @scope(SCOPE.Prototype)
            @component()
            class Parent {}

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                constructor(parent: Parent) {
                    super();
                    construct(parent);
                }

                start() {
                    start();
                }
            }

            application.start();
            construct.mockClear();
            start.mockClear();

            const entryName = entry === 'Parent' ? 'Child{Parent}' : 'Child';
            expect(() => application.getComponent(entry === 'Parent' ? Parent : Child)).toThrow(
                `CO10013：实例化组件失败，存在循环依赖: ${entryName} -c-> Child{Parent}`
            );
            expect(construct).not.toHaveBeenCalled();
            expect(start).not.toHaveBeenCalled();
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
        });

        test.each(['Parent', 'Child'])('场景 2：从 %s 请求字段依赖父类的多例子类时抛出 CO10013', (entry) => {
            const construct = jest.fn();
            const start = jest.fn();

            @scope(SCOPE.Prototype)
            @component()
            class Parent {}

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                @autowired()
                parent: Parent;

                constructor() {
                    super();
                    construct();
                }

                start() {
                    start();
                }
            }

            application.start();
            construct.mockClear();
            start.mockClear();

            const entryName = entry === 'Parent' ? 'Child{Parent}' : 'Child';
            expect(() => application.getComponent(entry === 'Parent' ? Parent : Child)).toThrow(
                `CO10013：实例化组件失败，存在循环依赖: ${entryName} -a-> Child{Parent}`
            );
            expect(construct).toHaveBeenCalledTimes(1);
            expect(start).not.toHaveBeenCalled();
            expect(consoleErrorSpy).not.toHaveBeenCalled();
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
        });

        test('场景 3：构造函数直接引用当前类，转换后为 undefined', () => {
            const construct = jest.fn();
            const init = jest.fn();

            @scope(SCOPE.Prototype)
            @component()
            class Parent {}

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                constructor(child: Child) {
                    super();
                    construct(child);
                }

                init() {
                    init();
                }
            }

            application.start();
            construct.mockClear();
            init.mockClear();

            const first = application.getComponent(Parent);
            const second = application.getComponent(Child);
            expect(first).toBeInstanceOf(Child);
            expect(second).toBeInstanceOf(Child);
            expect(second).not.toBe(first);
            expect(construct.mock.calls).toEqual([[undefined], [undefined]]);
            expect(init).toHaveBeenCalledTimes(2);
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
        });

        test('场景 4：autowired 直接引用当前类，转换后为 undefined', () => {
            @scope(SCOPE.Prototype)
            @component()
            class Parent {}

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                @autowired()
                child: Child;
            }

            application.start();

            const first = application.getComponent(Parent);
            const second = application.getComponent(Child);
            expect(first).toBeInstanceOf(Child);
            expect(second).toBeInstanceOf(Child);
            expect(second).not.toBe(first);
            expect(first.child).toBeUndefined();
            expect(second.child).toBeUndefined();
            expect(consoleErrorSpy).not.toHaveBeenCalled();
            expect(application.iocComponentFactory.singletonInstances.has(Child)).toBe(false);
        });
    });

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

    function expectNoSingletons(...classes: Class<any>[]) {
        for (const cls of classes) {
            expect(application.iocComponentFactory.singletonInstances.has(cls)).toBe(false);
        }
    }

    function expectCycle(request: () => unknown, path: string, ...classes: Class<any>[]) {
        expect(request).toThrow(`CO10013：实例化组件失败，存在循环依赖: ${path}`);
        expect(new Set(constructed).size).toBe(constructed.length);
        expect(started).toEqual([]);
        expectNoSingletons(...classes);
    }

    function expectLifecycle(...names: string[]) {
        for (const calls of [constructed, initialized, started]) {
            expect([...calls].sort()).toEqual([...names].sort());
        }
    }

    describe('二、两个组件直接循环', () => {
        describe('P2-01 cc', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> B -c-> Child{Parent}'],
                ['Child', 'Child -c-> B -c-> Child{Parent}'],
                ['B', 'B -c-> Child{Parent} -c-> B'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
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
                const entries = { Parent, Child, B };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B);
            });
        });

        describe('P2-02 ca', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> B -a-> Child{Parent}'],
                ['Child', 'Child -c-> B -a-> Child{Parent}'],
                ['B', 'B -a-> Child{Parent} -c-> B'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}

                @scope(SCOPE.Prototype)
                @component()
                class B extends Tracked {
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

                startTracking();
                const entries = { Parent, Child, B };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B);
            });
        });

        describe('P2-03 ac', () => {
            test.each([
                ['Parent', 'Child{Parent} -a-> B -c-> Child{Parent}'],
                ['Child', 'Child -a-> B -c-> Child{Parent}'],
                ['B', 'B -c-> Child{Parent} -a-> B'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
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

                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired()
                    b: B;
                }

                startTracking();
                const entries = { Parent, Child, B };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B);
            });
        });

        describe('P2-04 aa', () => {
            test.each([
                ['Parent', 'Child{Parent} -a-> B -a-> Child{Parent}'],
                ['Child', 'Child -a-> B -a-> Child{Parent}'],
                ['B', 'B -a-> Child{Parent} -a-> B'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}

                @scope(SCOPE.Prototype)
                @component()
                class B extends Tracked {
                    @autowired()
                    parent: Parent;
                }

                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired()
                    b: B;
                }

                startTracking();
                const entries = { Parent, Child, B };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B);
            });
        });
    });

    describe('三、三个组件间接循环', () => {
        describe('P3-01 ccc', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> B -c-> C -c-> Child{Parent}'],
                ['Child', 'Child -c-> B -c-> C -c-> Child{Parent}'],
                ['B', 'B -c-> C -c-> Child{Parent} -c-> B'],
                ['C', 'C -c-> Child{Parent} -c-> B -c-> C'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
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
                const entries = { Parent, Child, B, C };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
            });
        });

        describe('P3-02 cca', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> B -c-> C -a-> Child{Parent}'],
                ['Child', 'Child -c-> B -c-> C -a-> Child{Parent}'],
                ['B', 'B -c-> C -a-> Child{Parent} -c-> B'],
                ['C', 'C -a-> Child{Parent} -c-> B -c-> C'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}

                @scope(SCOPE.Prototype)
                @component()
                class C extends Tracked {
                    @autowired()
                    parent: Parent;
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
                const entries = { Parent, Child, B, C };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
            });
        });

        describe('P3-03 cac', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> B -a-> C -c-> Child{Parent}'],
                ['Child', 'Child -c-> B -a-> C -c-> Child{Parent}'],
                ['B', 'B -a-> C -c-> Child{Parent} -c-> B'],
                ['C', 'C -c-> Child{Parent} -c-> B -a-> C'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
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

                startTracking();
                const entries = { Parent, Child, B, C };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
            });
        });

        describe('P3-04 caa', () => {
            test.each([
                ['Parent', 'Child{Parent} -c-> B -a-> C -a-> Child{Parent}'],
                ['Child', 'Child -c-> B -a-> C -a-> Child{Parent}'],
                ['B', 'B -a-> C -a-> Child{Parent} -c-> B'],
                ['C', 'C -a-> Child{Parent} -c-> B -a-> C'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}

                @scope(SCOPE.Prototype)
                @component()
                class C extends Tracked {
                    @autowired()
                    parent: Parent;
                }

                @scope(SCOPE.Prototype)
                @component()
                class B extends Tracked {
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

                startTracking();
                const entries = { Parent, Child, B, C };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
            });
        });

        describe('P3-05 acc', () => {
            test.each([
                ['Parent', 'Child{Parent} -a-> B -c-> C -c-> Child{Parent}'],
                ['Child', 'Child -a-> B -c-> C -c-> Child{Parent}'],
                ['B', 'B -c-> C -c-> Child{Parent} -a-> B'],
                ['C', 'C -c-> Child{Parent} -a-> B -c-> C'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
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

                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired()
                    b: B;
                }

                startTracking();
                const entries = { Parent, Child, B, C };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
            });
        });

        describe('P3-06 aca', () => {
            test.each([
                ['Parent', 'Child{Parent} -a-> B -c-> C -a-> Child{Parent}'],
                ['Child', 'Child -a-> B -c-> C -a-> Child{Parent}'],
                ['B', 'B -c-> C -a-> Child{Parent} -a-> B'],
                ['C', 'C -a-> Child{Parent} -a-> B -c-> C'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}

                @scope(SCOPE.Prototype)
                @component()
                class C extends Tracked {
                    @autowired()
                    parent: Parent;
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

                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired()
                    b: B;
                }

                startTracking();
                const entries = { Parent, Child, B, C };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
            });
        });

        describe('P3-07 aac', () => {
            test.each([
                ['Parent', 'Child{Parent} -a-> B -a-> C -c-> Child{Parent}'],
                ['Child', 'Child -a-> B -a-> C -c-> Child{Parent}'],
                ['B', 'B -a-> C -c-> Child{Parent} -a-> B'],
                ['C', 'C -c-> Child{Parent} -a-> B -a-> C'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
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
                    @autowired()
                    c: C;
                }

                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired()
                    b: B;
                }

                startTracking();
                const entries = { Parent, Child, B, C };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
            });
        });

        describe('P3-08 aaa', () => {
            test.each([
                ['Parent', 'Child{Parent} -a-> B -a-> C -a-> Child{Parent}'],
                ['Child', 'Child -a-> B -a-> C -a-> Child{Parent}'],
                ['B', 'B -a-> C -a-> Child{Parent} -a-> B'],
                ['C', 'C -a-> Child{Parent} -a-> B -a-> C'],
            ])('从 %s 请求时拒绝循环', (entry, path) => {
                @scope(SCOPE.Prototype)
                @component()
                class Parent extends Tracked {}

                @scope(SCOPE.Prototype)
                @component()
                class C extends Tracked {
                    @autowired()
                    parent: Parent;
                }

                @scope(SCOPE.Prototype)
                @component()
                class B extends Tracked {
                    @autowired()
                    c: C;
                }

                @scope(SCOPE.Prototype)
                @component()
                class Child extends Parent {
                    @autowired()
                    b: B;
                }

                startTracking();
                const entries = { Parent, Child, B, C };
                expectCycle(() => application.getComponent(entries[entry]), path, Child, B, C);
            });
        });
    });

    describe('四、循环中多个节点都有唯一子类', () => {
        describe('两边都引用父类', () => {
            describe('cc', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -c-> ChildB{ParentB} -c-> ChildA{ParentA}'],
                    ['ChildA', 'ChildA -c-> ChildB{ParentB} -c-> ChildA{ParentA}'],
                    ['ParentB', 'ChildB{ParentB} -c-> ChildA{ParentA} -c-> ChildB{ParentB}'],
                    ['ChildB', 'ChildB -c-> ChildA{ParentA} -c-> ChildB{ParentB}'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });

            describe('ca', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -c-> ChildB{ParentB} -a-> ChildA{ParentA}'],
                    ['ChildA', 'ChildA -c-> ChildB{ParentB} -a-> ChildA{ParentA}'],
                    ['ParentB', 'ChildB{ParentB} -a-> ChildA{ParentA} -c-> ChildB{ParentB}'],
                    ['ChildB', 'ChildB -a-> ChildA{ParentA} -c-> ChildB{ParentB}'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });

            describe('ac', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -a-> ChildB{ParentB} -c-> ChildA{ParentA}'],
                    ['ChildA', 'ChildA -a-> ChildB{ParentB} -c-> ChildA{ParentA}'],
                    ['ParentB', 'ChildB{ParentB} -c-> ChildA{ParentA} -a-> ChildB{ParentB}'],
                    ['ChildB', 'ChildB -c-> ChildA{ParentA} -a-> ChildB{ParentB}'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });

            describe('aa', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -a-> ChildB{ParentB} -a-> ChildA{ParentA}'],
                    ['ChildA', 'ChildA -a-> ChildB{ParentB} -a-> ChildA{ParentA}'],
                    ['ParentB', 'ChildB{ParentB} -a-> ChildA{ParentA} -a-> ChildB{ParentB}'],
                    ['ChildB', 'ChildB -a-> ChildA{ParentA} -a-> ChildB{ParentB}'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });
        });

        describe('第一边引用实际子类', () => {
            describe('cc', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -c-> ChildB -c-> ChildA{ParentA}'],
                    ['ChildA', 'ChildA -c-> ChildB -c-> ChildA{ParentA}'],
                    ['ParentB', 'ChildB{ParentB} -c-> ChildA{ParentA} -c-> ChildB'],
                    ['ChildB', 'ChildB -c-> ChildA{ParentA} -c-> ChildB'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });

            describe('ca', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -c-> ChildB -a-> ChildA{ParentA}'],
                    ['ChildA', 'ChildA -c-> ChildB -a-> ChildA{ParentA}'],
                    ['ParentB', 'ChildB{ParentB} -a-> ChildA{ParentA} -c-> ChildB'],
                    ['ChildB', 'ChildB -a-> ChildA{ParentA} -c-> ChildB'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });

            describe('ac', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -a-> ChildB -c-> ChildA{ParentA}'],
                    ['ChildA', 'ChildA -a-> ChildB -c-> ChildA{ParentA}'],
                    ['ParentB', 'ChildB{ParentB} -c-> ChildA{ParentA} -a-> ChildB'],
                    ['ChildB', 'ChildB -c-> ChildA{ParentA} -a-> ChildB'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });

            describe('aa', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -a-> ChildB -a-> ChildA{ParentA}'],
                    ['ChildA', 'ChildA -a-> ChildB -a-> ChildA{ParentA}'],
                    ['ParentB', 'ChildB{ParentB} -a-> ChildA{ParentA} -a-> ChildB'],
                    ['ChildB', 'ChildB -a-> ChildA{ParentA} -a-> ChildB'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });
        });

        describe('第二边引用实际子类', () => {
            describe('cc', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -c-> ChildB{ParentB} -c-> ChildA'],
                    ['ChildA', 'ChildA -c-> ChildB{ParentB} -c-> ChildA'],
                    ['ParentB', 'ChildB{ParentB} -c-> ChildA -c-> ChildB{ParentB}'],
                    ['ChildB', 'ChildB -c-> ChildA -c-> ChildB{ParentB}'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });

            describe('ca', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -c-> ChildB{ParentB} -a-> ChildA'],
                    ['ChildA', 'ChildA -c-> ChildB{ParentB} -a-> ChildA'],
                    ['ParentB', 'ChildB{ParentB} -a-> ChildA -c-> ChildB{ParentB}'],
                    ['ChildB', 'ChildB -a-> ChildA -c-> ChildB{ParentB}'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });

            describe('ac', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -a-> ChildB{ParentB} -c-> ChildA'],
                    ['ChildA', 'ChildA -a-> ChildB{ParentB} -c-> ChildA'],
                    ['ParentB', 'ChildB{ParentB} -c-> ChildA -a-> ChildB{ParentB}'],
                    ['ChildB', 'ChildB -c-> ChildA -a-> ChildB{ParentB}'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });

            describe('aa', () => {
                test.each([
                    ['ParentA', 'ChildA{ParentA} -a-> ChildB{ParentB} -a-> ChildA'],
                    ['ChildA', 'ChildA -a-> ChildB{ParentB} -a-> ChildA'],
                    ['ParentB', 'ChildB{ParentB} -a-> ChildA -a-> ChildB{ParentB}'],
                    ['ChildB', 'ChildB -a-> ChildA -a-> ChildB{ParentB}'],
                ])('从 %s 请求时拒绝循环', (entry, path) => {
                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentA extends Tracked {}

                    @scope(SCOPE.Prototype)
                    @component()
                    class ParentB extends Tracked {}

                    @scope(SCOPE.Prototype)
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

                    startTracking();
                    const entries = { ParentA, ChildA, ParentB, ChildB };
                    expectCycle(() => application.getComponent(entries[entry]), path, ChildA, ChildB);
                });
            });
        });

        describe('两边都引用实际子类', () => {
            test.each(['ParentA', 'ParentB'])('cc：从 %s 请求时前向引用为 undefined', (entry) => {
                @scope(SCOPE.Prototype)
                @component()
                class ParentA extends Tracked {}

                @scope(SCOPE.Prototype)
                @component()
                class ParentB extends Tracked {}

                @scope(SCOPE.Prototype)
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

                startTracking();

                if (entry === 'ParentA') {
                    const first = application.getComponent(ParentA);
                    const second = application.getComponent(ParentA);
                    expect(first).toBeInstanceOf(ChildA);
                    expect(second).toBeInstanceOf(ChildA);
                    expect(second).not.toBe(first);
                    expect(first.childB).toBeUndefined();
                    expect(second.childB).toBeUndefined();
                    expectLifecycle('ChildA', 'ChildA');
                } else {
                    const first = application.getComponent(ParentB);
                    const second = application.getComponent(ParentB);
                    expect(first).toBeInstanceOf(ChildB);
                    expect(second).toBeInstanceOf(ChildB);
                    expect(second).not.toBe(first);
                    expect(first.childA).toBeInstanceOf(ChildA);
                    expect(second.childA).toBeInstanceOf(ChildA);
                    expect(second.childA).not.toBe(first.childA);
                    expect(first.childA.childB).toBeUndefined();
                    expect(second.childA.childB).toBeUndefined();
                    expectLifecycle('ChildA', 'ChildA', 'ChildB', 'ChildB');
                }
                expectNoSingletons(ChildA, ChildB);
            });

            test.each(['ParentA', 'ParentB'])('ca：从 %s 请求时前向引用为 undefined', (entry) => {
                @scope(SCOPE.Prototype)
                @component()
                class ParentA extends Tracked {}

                @scope(SCOPE.Prototype)
                @component()
                class ParentB extends Tracked {}

                @scope(SCOPE.Prototype)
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

                startTracking();

                if (entry === 'ParentA') {
                    const first = application.getComponent(ParentA);
                    const second = application.getComponent(ParentA);
                    expect(first).toBeInstanceOf(ChildA);
                    expect(second).toBeInstanceOf(ChildA);
                    expect(second).not.toBe(first);
                    expect(first.childB).toBeUndefined();
                    expect(second.childB).toBeUndefined();
                    expectLifecycle('ChildA', 'ChildA');
                } else {
                    const first = application.getComponent(ParentB);
                    const second = application.getComponent(ParentB);
                    expect(first).toBeInstanceOf(ChildB);
                    expect(second).toBeInstanceOf(ChildB);
                    expect(second).not.toBe(first);
                    expect(first.childA).toBeInstanceOf(ChildA);
                    expect(second.childA).toBeInstanceOf(ChildA);
                    expect(second.childA).not.toBe(first.childA);
                    expect(first.childA.childB).toBeUndefined();
                    expect(second.childA.childB).toBeUndefined();
                    expectLifecycle('ChildA', 'ChildA', 'ChildB', 'ChildB');
                }
                expectNoSingletons(ChildA, ChildB);
            });

            test.each(['ParentA', 'ParentB'])('ac：从 %s 请求时前向引用为 undefined', (entry) => {
                @scope(SCOPE.Prototype)
                @component()
                class ParentA extends Tracked {}

                @scope(SCOPE.Prototype)
                @component()
                class ParentB extends Tracked {}

                @scope(SCOPE.Prototype)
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

                startTracking();

                if (entry === 'ParentA') {
                    const first = application.getComponent(ParentA);
                    const second = application.getComponent(ParentA);
                    expect(first).toBeInstanceOf(ChildA);
                    expect(second).toBeInstanceOf(ChildA);
                    expect(second).not.toBe(first);
                    expect(first.childB).toBeUndefined();
                    expect(second.childB).toBeUndefined();
                    expectLifecycle('ChildA', 'ChildA');
                } else {
                    const first = application.getComponent(ParentB);
                    const second = application.getComponent(ParentB);
                    expect(first).toBeInstanceOf(ChildB);
                    expect(second).toBeInstanceOf(ChildB);
                    expect(second).not.toBe(first);
                    expect(first.childA).toBeInstanceOf(ChildA);
                    expect(second.childA).toBeInstanceOf(ChildA);
                    expect(second.childA).not.toBe(first.childA);
                    expect(first.childA.childB).toBeUndefined();
                    expect(second.childA.childB).toBeUndefined();
                    expectLifecycle('ChildA', 'ChildA', 'ChildB', 'ChildB');
                }
                expectNoSingletons(ChildA, ChildB);
            });

            test.each(['ParentA', 'ParentB'])('aa：从 %s 请求时前向引用为 undefined', (entry) => {
                @scope(SCOPE.Prototype)
                @component()
                class ParentA extends Tracked {}

                @scope(SCOPE.Prototype)
                @component()
                class ParentB extends Tracked {}

                @scope(SCOPE.Prototype)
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

                startTracking();

                if (entry === 'ParentA') {
                    const first = application.getComponent(ParentA);
                    const second = application.getComponent(ParentA);
                    expect(first).toBeInstanceOf(ChildA);
                    expect(second).toBeInstanceOf(ChildA);
                    expect(second).not.toBe(first);
                    expect(first.childB).toBeUndefined();
                    expect(second.childB).toBeUndefined();
                    expectLifecycle('ChildA', 'ChildA');
                } else {
                    const first = application.getComponent(ParentB);
                    const second = application.getComponent(ParentB);
                    expect(first).toBeInstanceOf(ChildB);
                    expect(second).toBeInstanceOf(ChildB);
                    expect(second).not.toBe(first);
                    expect(first.childA).toBeInstanceOf(ChildA);
                    expect(second.childA).toBeInstanceOf(ChildA);
                    expect(second.childA).not.toBe(first.childA);
                    expect(first.childA.childB).toBeUndefined();
                    expect(second.childA.childB).toBeUndefined();
                    expectLifecycle('ChildA', 'ChildA', 'ChildB', 'ChildB');
                }
                expectNoSingletons(ChildA, ChildB);
            });
        });
    });

    describe('五、循环由唯一子类引入', () => {
        test('cc：回边直接引用后声明的 Child 时转换为 undefined', () => {
            @scope(SCOPE.Prototype)
            @component()
            class Parent extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class B extends Tracked {
                child: Child;

                constructor(child: Child) {
                    super();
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

            startTracking();

            const first = application.getComponent(Parent);
            const second = application.getComponent(Parent);
            expect(first).toBeInstanceOf(Child);
            expect(second).toBeInstanceOf(Child);
            expect(second).not.toBe(first);
            expect(first.b).toBeInstanceOf(B);
            expect(second.b).toBeInstanceOf(B);
            expect(second.b).not.toBe(first.b);
            expect(first.b.child).toBeUndefined();
            expect(second.b.child).toBeUndefined();
            expectLifecycle('Child', 'Child', 'B', 'B');
            expectNoSingletons(Child, B);
        });

        test('ca：回边直接引用后声明的 Child 时转换为 undefined', () => {
            @scope(SCOPE.Prototype)
            @component()
            class Parent extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class B extends Tracked {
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

            startTracking();

            const first = application.getComponent(Parent);
            const second = application.getComponent(Parent);
            expect(first).toBeInstanceOf(Child);
            expect(second).toBeInstanceOf(Child);
            expect(second).not.toBe(first);
            expect(first.b).toBeInstanceOf(B);
            expect(second.b).toBeInstanceOf(B);
            expect(second.b).not.toBe(first.b);
            expect(first.b.child).toBeUndefined();
            expect(second.b.child).toBeUndefined();
            expectLifecycle('Child', 'Child', 'B', 'B');
            expectNoSingletons(Child, B);
        });

        test('ac：回边直接引用后声明的 Child 时转换为 undefined', () => {
            @scope(SCOPE.Prototype)
            @component()
            class Parent extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class B extends Tracked {
                child: Child;

                constructor(child: Child) {
                    super();
                    this.child = child;
                }
            }

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            startTracking();

            const first = application.getComponent(Parent);
            const second = application.getComponent(Parent);
            expect(first).toBeInstanceOf(Child);
            expect(second).toBeInstanceOf(Child);
            expect(second).not.toBe(first);
            expect(first.b).toBeInstanceOf(B);
            expect(second.b).toBeInstanceOf(B);
            expect(second.b).not.toBe(first.b);
            expect(first.b.child).toBeUndefined();
            expect(second.b.child).toBeUndefined();
            expectLifecycle('Child', 'Child', 'B', 'B');
            expectNoSingletons(Child, B);
        });

        test('aa：回边直接引用后声明的 Child 时转换为 undefined', () => {
            @scope(SCOPE.Prototype)
            @component()
            class Parent extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class B extends Tracked {
                @autowired()
                child: Child;
            }

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            startTracking();

            const first = application.getComponent(Parent);
            const second = application.getComponent(Parent);
            expect(first).toBeInstanceOf(Child);
            expect(second).toBeInstanceOf(Child);
            expect(second).not.toBe(first);
            expect(first.b).toBeInstanceOf(B);
            expect(second.b).toBeInstanceOf(B);
            expect(second.b).not.toBe(first.b);
            expect(first.b.child).toBeUndefined();
            expect(second.b.child).toBeUndefined();
            expectLifecycle('Child', 'Child', 'B', 'B');
            expectNoSingletons(Child, B);
        });
    });

    function expectDistinct(first: unknown, second: unknown, cls: Class<any>) {
        expect(first).toBeInstanceOf(cls);
        expect(second).toBeInstanceOf(cls);
        expect(second).not.toBe(first);
    }

    describe('六、继承祖先类的依赖注入', () => {
        test('场景 1：父类字段参与注入，但 B 引用尚未声明的 Parent 时得到 undefined', () => {
            @scope(SCOPE.Prototype)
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

            startTracking();

            const first = application.getComponent(Parent);
            const second = application.getComponent(Parent);
            expectDistinct(first, second, Child);
            expectDistinct(first.b, second.b, B);
            expect(first.b.parent).toBeUndefined();
            expect(second.b.parent).toBeUndefined();
            expectNoSingletons(Child, B);
        });

        test('场景 2：B 的构造函数引用尚未声明的 Parent 时得到 undefined', () => {
            @scope(SCOPE.Prototype)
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

            startTracking();

            const first = application.getComponent(Parent);
            const second = application.getComponent(Parent);
            expectDistinct(first, second, Child);
            expectDistinct(first.b, second.b, B);
            expect(first.b.parent).toBeUndefined();
            expect(second.b.parent).toBeUndefined();
            expectNoSingletons(Child, B);
        });

        test('场景 3：已注册父类和子类的 autowired 字段按继承顺序注入', () => {
            const order: string[] = [];

            @scope(SCOPE.Prototype)
            @component()
            class A {
                constructor() {
                    order.push('A');
                }
            }

            @scope(SCOPE.Prototype)
            @component()
            class B {
                constructor() {
                    order.push('B');
                }
            }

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

            startTracking();

            order.length = 0;
            const first = application.getComponent(Parent);
            expect(order).toEqual(['A', 'B']);
            order.length = 0;
            const second = application.getComponent(Parent);
            expect(order).toEqual(['A', 'B']);
            expectDistinct(first, second, Child);
            expectDistinct(first.a, second.a, A);
            expectDistinct(first.b, second.b, B);
            expect(application.metadataRepository.listFieldByMetadataCls(Parent, cocoMvc.Autowired)).toEqual(['a']);
            expect(application.metadataRepository.listFieldByMetadataCls(Child, cocoMvc.Autowired)).toEqual(['b']);
            expectNoSingletons(Child, A, B);
        });

        test('场景 4：继承的 autowired 字段使用父类自己的 qualifier', () => {
            @scope(SCOPE.Prototype)
            @component()
            class Service extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class ServiceA extends Service {}

            @scope(SCOPE.Prototype)
            @component()
            class ServiceB extends Service {}

            @scope(SCOPE.Prototype)
            @component()
            class Parent {
                @qualifier('ServiceB')
                @autowired()
                service: Service;
            }

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {}

            startTracking();

            const first = application.getComponent(Parent);
            const second = application.getComponent(Parent);
            expectDistinct(first, second, Child);
            expectDistinct(first.service, second.service, ServiceB);
            expectLifecycle('ServiceB', 'ServiceB');
            expectNoSingletons(Child, ServiceA, ServiceB);
        });

        test('场景 5：遇到未注册中间父类后，不注入它和更上层父类的字段', () => {
            @scope(SCOPE.Prototype)
            @component()
            class A extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class B extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class C extends Tracked {}

            @scope(SCOPE.Prototype)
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

            startTracking();

            const first = application.getComponent(Base);
            const second = application.getComponent(Base);
            expectDistinct(first, second, Child);
            expect(first.a).toBeUndefined();
            expect(second.a).toBeUndefined();
            expect(first.b).toBeUndefined();
            expect(second.b).toBeUndefined();
            expectDistinct(first.c, second.c, C);
            expectLifecycle('C', 'C');
            expectNoSingletons(Child, A, B, C);
        });

        test('场景 6：三层均注册时通过 qualifier 选择子类并注入三层字段', () => {
            @scope(SCOPE.Prototype)
            @component()
            class A {}

            @scope(SCOPE.Prototype)
            @component()
            class B {}

            @scope(SCOPE.Prototype)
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

            startTracking();

            const first = application.getComponent(Base, { qualifier: 'Child' });
            const second = application.getComponent(Base, { qualifier: 'Child' });
            expectDistinct(first, second, Child);
            expectDistinct(first.a, second.a, A);
            expectDistinct(first.b, second.b, B);
            expectDistinct(first.c, second.c, C);
            expectNoSingletons(Child, A, B, C);
        });

        test('场景 7：未注册祖先之前的已注册父类字段仍会注入', () => {
            @scope(SCOPE.Prototype)
            @component()
            class A extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class B extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class C extends Tracked {}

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

            startTracking();

            const first = application.getComponent(Middle);
            const second = application.getComponent(Middle);
            expectDistinct(first, second, Child);
            expect(first.a).toBeUndefined();
            expect(second.a).toBeUndefined();
            expectDistinct(first.b, second.b, B);
            expectDistinct(first.c, second.c, C);
            expectLifecycle('B', 'B', 'C', 'C');
            expectNoSingletons(Child, A, B, C);
        });

        test('场景 8：子类同名 autowired 字段覆盖父类字段和 qualifier', () => {
            @scope(SCOPE.Prototype)
            @component()
            class Service extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class ServiceA extends Service {}

            @scope(SCOPE.Prototype)
            @component()
            class ServiceB extends Service {}

            @scope(SCOPE.Prototype)
            @component()
            class Parent {
                @qualifier('ServiceA')
                @autowired()
                service: Service;
            }

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                @qualifier('ServiceB')
                @autowired()
                service: Service;
            }

            startTracking();

            const first = application.getComponent(Parent);
            const second = application.getComponent(Parent);
            expectDistinct(first, second, Child);
            expectDistinct(first.service, second.service, ServiceB);
            expectLifecycle('ServiceB', 'ServiceB');
            expectNoSingletons(Child, ServiceA, ServiceB);
        });

        test('场景 9：父类有构造函数依赖而子类无构造函数时，不继承父类依赖', () => {
            let aCreated = 0;

            @scope(SCOPE.Prototype)
            @component()
            class A {
                constructor() {
                    aCreated++;
                }
            }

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
            class Child extends Parent {}

            startTracking();

            aCreated = 0;
            const first = application.getComponent(Parent);
            const second = application.getComponent(Parent);
            expectDistinct(first, second, Child);
            expect(first.a).toBeUndefined();
            expect(second.a).toBeUndefined();
            expect(aCreated).toBe(0);
            expectNoSingletons(Child, A);
        });

        test('场景 10：子类自己的构造函数依赖形成回边时，仍抛出循环依赖异常', () => {
            let xCreated = 0;

            @scope(SCOPE.Prototype)
            @component()
            class X {
                constructor() {
                    xCreated++;
                }
            }

            @scope(SCOPE.Prototype)
            @component()
            class Parent {
                constructor(x: X) {}
            }

            @scope(SCOPE.Prototype)
            @component()
            class B {
                @autowired()
                parent: Parent;
            }

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                constructor(b: B) {
                    super(undefined);
                }
            }

            startTracking();

            xCreated = 0;
            expectCycle(() => application.getComponent(Parent), 'Child{Parent} -c-> B -a-> Child{Parent}', Child, B, X);
            expect(xCreated).toBe(0);
        });
    });

    describe('七、多例实例身份和失败恢复', () => {
        test('场景 1：同一次请求的两个分支分别创建同一种多例', () => {
            @scope(SCOPE.Prototype)
            @component()
            class D extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class Left extends Tracked {
                @autowired()
                d: D;
            }

            @scope(SCOPE.Prototype)
            @component()
            class Right extends Tracked {
                @autowired()
                d: D;
            }

            @scope(SCOPE.Prototype)
            @component()
            class Parent extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                @autowired()
                left: Left;

                @autowired()
                right: Right;
            }

            startTracking();

            const child = application.getComponent(Parent);
            expect(child).toBeInstanceOf(Child);
            expect(child.left).toBeInstanceOf(Left);
            expect(child.right).toBeInstanceOf(Right);
            expectDistinct(child.left.d, child.right.d, D);
            expectLifecycle('Child', 'Left', 'Right', 'D', 'D');
            expectNoSingletons(Child, Left, Right, D);
        });

        test('场景 2：从父类、实际子类和组件 id 请求时分别创建新实例', () => {
            @scope(SCOPE.Prototype)
            @component()
            class Parent extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class B extends Tracked {
                @autowired()
                child: Child;
            }

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            startTracking();

            const parentId = application.iocComponentDefinition.getDefinition(Parent).id;
            const instances = [
                application.getComponent(Parent),
                application.getComponent(Child),
                application.getComponent(parentId),
            ];
            for (const instance of instances) {
                expect(instance).toBeInstanceOf(Child);
                expect(instance.b).toBeInstanceOf(B);
                expect(instance.b.child).toBeUndefined();
            }
            expect(new Set(instances).size).toBe(3);
            expect(new Set(instances.map((instance) => instance.b)).size).toBe(3);
            expectLifecycle('Child', 'Child', 'Child', 'B', 'B', 'B');
            expectNoSingletons(Child, B);
        });

        test('场景 3：同一 Application 连续请求循环图时每次重新创建并报告 CO10013', () => {
            @scope(SCOPE.Prototype)
            @component()
            class Parent extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class B extends Tracked {
                @autowired()
                parent: Parent;
            }

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            startTracking();

            const path = 'Child{Parent} -a-> B -a-> Child{Parent}';
            expectCycle(() => application.getComponent(Parent), path, Child, B);
            expect(constructed).toEqual(['Child', 'B']);
            expect(() => application.getComponent(Parent)).toThrow(`CO10013：实例化组件失败，存在循环依赖: ${path}`);
            expect(constructed).toEqual(['Child', 'B', 'Child', 'B']);
            expect(started).toEqual([]);
            expectNoSingletons(Child, B);
        });

        test('场景 4：依赖 init 抛错后可以重试并获得全新实例', () => {
            let fail = true;
            const children: Child[] = [];
            const dependencies: B[] = [];

            @scope(SCOPE.Prototype)
            @component()
            class B extends Tracked {
                constructor() {
                    super();
                    dependencies.push(this);
                }

                init() {
                    if (fail) {
                        throw new Error('B.init failed');
                    }
                    super.init();
                }
            }

            @scope(SCOPE.Prototype)
            @component()
            class Parent extends Tracked {}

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

            startTracking();
            children.length = 0;
            dependencies.length = 0;

            expect(() => application.getComponent(Parent)).toThrow('B.init failed');
            expect(constructed).toEqual(['Child', 'B']);
            expect(started).toEqual([]);
            expectNoSingletons(Child, B);

            fail = false;
            const child = application.getComponent(Parent);
            expectDistinct(children[0], child, Child);
            expectDistinct(dependencies[0], child.b, B);
            expect(children).toHaveLength(2);
            expect(dependencies).toHaveLength(2);
            expect(started).toEqual(['Child', 'B']);
            expect(initialized).toEqual(['B', 'Child']);
            expectNoSingletons(Child, B);
        });

        test('场景 5：循环异常后仍能创建无关多例组件', () => {
            @scope(SCOPE.Prototype)
            @component()
            class Parent extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class B extends Tracked {
                @autowired()
                parent: Parent;
            }

            @scope(SCOPE.Prototype)
            @component()
            class Child extends Parent {
                @autowired()
                b: B;
            }

            @scope(SCOPE.Prototype)
            @component()
            class OtherParent extends Tracked {}

            @scope(SCOPE.Prototype)
            @component()
            class OtherChild extends OtherParent {}

            startTracking();

            expectCycle(() => application.getComponent(Parent), 'Child{Parent} -a-> B -a-> Child{Parent}', Child, B);
            const first = application.getComponent(OtherParent);
            const second = application.getComponent(OtherParent);
            expectDistinct(first, second, OtherChild);
            expect(started).toEqual(['OtherChild', 'OtherChild']);
            expectNoSingletons(Child, B, OtherChild);
        });

        test.todo('场景 6：init 内调用 getComponent 再次请求正在创建的多例时抛出 CO10013');
    });
});
