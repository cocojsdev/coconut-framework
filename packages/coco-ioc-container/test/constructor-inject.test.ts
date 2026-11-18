describe('@constructorInject装饰器', () => {
    let Application;
    let application;
    let cocoMvc;
    let component;
    let scope;
    let SCOPE;
    let constructorInject;
    let ConstructorInject;
    let consoleErrorSpy;
    beforeEach(async () => {
        consoleErrorSpy = jest.spyOn(console, 'error');
        consoleErrorSpy.mockImplementation(() => {});
        cocoMvc = await import('@cocojs/mvc');
        Application = cocoMvc.Application;
        component = cocoMvc.component;
        scope = cocoMvc.scope;
        SCOPE = cocoMvc.SCOPE;
        constructorInject = cocoMvc.constructorInject;
        ConstructorInject = cocoMvc.ConstructorInject;
        application = new Application();
        cocoMvc.registerMvcApi(application);
    });

    afterEach(() => {
        cocoMvc.cleanCache();
        cocoMvc.unregisterMvcApi();
        application.destructor();
        jest.resetModules();
        consoleErrorSpy.mockRestore();
    });

    test('支持通过id获取constructorInject类', () => {
        application.start();
        const cls = application.getMetaClassById('ConstructorInject');
        expect(cls).toBe(ConstructorInject);
    });

    test('@constructorInject装饰器不能装饰在字段上', () => {
        @component()
        class Button {
            @constructorInject()
            field: string;
        }

        application.start();
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            'CO10005：%s 类 %s 字段上field装饰器 %s 只能用于装饰%s',
            'Button',
            'field',
            '@constructorInject',
            'class'
        );
    });

    test('@constructorInject装饰器不能装饰在method上', () => {
        @component()
        class Button {
            @constructorInject()
            getName() {}
        }

        application.start();
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            'CO10006：%s 类 %s 方法上method装饰器 %s 只能用于装饰%s',
            'Button',
            'getName',
            '@constructorInject',
            'class'
        );
    });

    test('注入原始数据类型会自动传入undefined', () => {
        let fn1: any = 22;
        let fn2: any = 22;
        let fn3: any = 22;
        let fn4: any = 22;
        let fn5: any = 22;
        let fn6: any = 22;
        let fn7: any = 22;

        @component()
        class ButtonA {
            constructor(str: string, num: number, bool: boolean, obj: object, nul: null, und: undefined, sym: symbol) {
                fn1 = str;
                fn2 = num;
                fn3 = bool;
                fn4 = obj;
                fn5 = nul;
                fn6 = und;
                fn7 = sym;
            }
        }

        application.start();
        application.getComponent(ButtonA);
        expect(fn1).toBe(undefined);
        expect(fn2).toBe(undefined);
        expect(fn3).toBe(undefined);
        expect(fn4).toBe(undefined);
        expect(fn5).toBe(undefined);
        expect(fn6).toBe(undefined);
        expect(fn7).toBe(undefined);
    });

    test('注入包装类会自动传入undefined', () => {
        let fn1: any = 22;
        let fn2: any = 22;
        let fn3: any = 22;
        let fn5: any = 22;

        @component()
        class ButtonA {
            constructor(str: String, num: Number, bool: Boolean, sym: Symbol) {
                fn1 = str;
                fn2 = num;
                fn3 = bool;
                fn5 = sym;
            }
        }

        application.start();
        application.getComponent(ButtonA);
        expect(fn1).toBe(undefined);
        expect(fn2).toBe(undefined);
        expect(fn3).toBe(undefined);
        expect(fn5).toBe(undefined);
    });

    test('注入内置对象构造函数会自动传入undefined', () => {
        let fn1: any = 22;
        let fn2: any = 22;
        let fn3: any = 22;
        let fn4: any = 22;
        let fn5: any = 22;

        @component()
        class ButtonA {
            constructor(obj: Object, arr: Array<any>, fn: Function, set: Set<any>, map: Map<any, any>) {
                fn1 = obj;
                fn2 = arr;
                fn3 = fn;
                fn4 = set;
                fn5 = map;
            }
        }

        application.start();
        application.getComponent(ButtonA);
        expect(fn1).toBe(undefined);
        expect(fn2).toBe(undefined);
        expect(fn3).toBe(undefined);
        expect(fn4).toBe(undefined);
        expect(fn5).toBe(undefined);
    });

    test('注入内置对象值会自动传入undefined', () => {
        let fn1: any = 22;
        let fn2: any = 22;
        let fn3: any = 22;

        @component()
        class ButtonA {
            constructor(obj: {}, arr: [], fn: () => {}) {
                fn1 = obj;
                fn2 = arr;
                fn3 = fn;
            }
        }

        application.start();
        application.getComponent(ButtonA);
        expect(fn1).toBe(undefined);
        expect(fn2).toBe(undefined);
        expect(fn3).toBe(undefined);
    });

    // TODO: 未注册的标识符会报：Like is not defined，可以妥善的处理吗？
    xtest('不能识别的标识符会自动传入undefined', () => {
        let fn: any = 22;

        @component()
        @constructorInject()
        class ButtonA {
            // @ts-expect-error - 故意使用未定义的标识符来测试系统如何处理
            constructor(like: Like) {
                fn = like;
            }
        }

        application.start();
        application.getComponent(ButtonA);
        expect(fn).toBe(undefined);
    });

    // TODO: compiler添加对类型的类型兼容
    xtest('申明ts中的类型会自动传入undefined', () => {
        let fn1: any = 22;
        let fn2: any = 22;
        let fn3: any = 22;

        type t = string;
        interface inter {}
        enum e {}

        @component()
        @constructorInject()
        class ButtonA {
            constructor(obj: t, arr: inter, fn: e) {
                fn1 = obj;
                fn2 = arr;
                fn3 = fn;
            }
        }

        application.start();
        application.getComponent(ButtonA);
        expect(fn1).toBe(undefined);
        expect(fn2).toBe(undefined);
        expect(fn3).toBe(undefined);
    });

    describe('初始化的组件的scope都是singleton', () => {
        test('AOT 保留自引用，constructorInject 注入自己时抛出循环依赖', () => {
            @component()
            class Button {
                constructor(button: Button) {}
            }
            application.start();
            expect(() => application.getComponent(Button)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: Button -c-> Button'
            );
        });

        test('AOT 保留前向引用，constructorInject 相互注入时抛出循环依赖', () => {
            @component()
            class ButtonA {
                constructor(buttonB: ButtonB) {}
            }

            @component()
            class ButtonB {
                constructor(buttonA: ButtonA) {}
            }

            application.start();
            expect(() => application.getComponent(ButtonA)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: ButtonA -c-> ButtonB -c-> ButtonA'
            );
            expect(() => application.getComponent(ButtonB)).toThrow(
                'CO10013：实例化组件失败，存在循环依赖: ButtonB -c-> ButtonA -c-> ButtonB'
            );
        });
    });

    xdescribe('初始化的组件的scope都是prototype', () => {
        xtest('不能通过constructorInject装饰器注入自己', () => {
            @constructorInject()
            @scope(SCOPE.Prototype)
            @component()
            class Button {
                constructor(button: Button) {}
            }
            application.start();
            try {
                application.getComponent(Button);
            } catch (e) {
                console.log('e', e);
                expect(e.message).toBe('CO10011：实例化组件失败，Button 类通过构造函数注入依赖不能是自己');
            }
        });

        xtest('不能通过autowired装饰器注入自己', () => {});

        xtest('多个构造函数依赖不能直接循环依赖循环', () => {});

        xtest('多个构造函数依赖不能间接循环依赖', () => {});
    });
});
