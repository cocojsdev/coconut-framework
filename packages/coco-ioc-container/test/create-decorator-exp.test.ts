describe('create-decorator-exp:createDecoratorExp', () => {
    let cocoMvc;
    let Metadata;
    let Application;
    let application;
    let createDecoratorExp;
    let createPlaceholderDecoratorExp;

    beforeEach(async () => {
        cocoMvc = await import('@cocojs/mvc');
        Metadata = cocoMvc.Metadata;
        Application = cocoMvc.Application;
        application = new Application();
        createDecoratorExp = cocoMvc.createDecoratorExp;
        createPlaceholderDecoratorExp = cocoMvc.createPlaceholderDecoratorExp;
    });

    afterEach(() => {
        application.destructor();
        cocoMvc.getRegistry().clear();
        cocoMvc.cleanCache();
        jest.resetModules();
    });

    test('一个元数据创建多个装饰器会报错', () => {
        let errorMsg = '';
        class M extends Metadata {}
        try {
            createDecoratorExp(M);
            createDecoratorExp(M);
        } catch (error) {
            errorMsg = error.message;
        }
        expect(errorMsg).toBe('CO10014：元数据类 M 创建了不止一个装饰器，每个元数据类只能创建一个对应的装饰器。');
    });

    test('和createPlaceholderDecoratorExp使用同一个元数据类创建装饰器，会报错', () => {
        let errorMsg = '';

        const d = createPlaceholderDecoratorExp();
        @d.decorateSelf()
        class M extends Metadata {}
        try {
            createDecoratorExp(M);
        } catch (error) {
            errorMsg = error.message;
        }
        expect(errorMsg).toBe('CO10014：元数据类 M 创建了不止一个装饰器，每个元数据类只能创建一个对应的装饰器。');
    });

    test('createDecoratorExp第一个参数必须是Metadata的子类', () => {
        let errorMsg = '';
        try {
            class A {}
            createDecoratorExp(A);
        } catch (e) {
            errorMsg = e.message;
        }
        expect(errorMsg).toBe('CO10018：createDecoratorExp的第一个参数 A 必须是Metadata的子类。');
    });

    test('createDecoratorExp第一个参数也不能是Metadata的后代类', () => {
        let errorMsg = '';
        try {
            class Sub extends Metadata {}
            class A extends Sub {}
            createDecoratorExp(A);
        } catch (e) {
            errorMsg = e.message;
        }
        expect(errorMsg).toBe('CO10018：createDecoratorExp的第一个参数 A 必须是Metadata的子类。');
    });

    test('createDecoratorExp第一个参数不能使用数字', () => {
        let shouldThrowError = false;
        try {
            // @ts-ignore
            createDecoratorExp(1);
        } catch (e) {
            shouldThrowError = true;
        }
        expect(shouldThrowError).toBe(true);
    });

    test('createDecoratorExp第一个参数不能使用字符串', () => {
        let shouldThrowError = false;
        try {
            // @ts-ignore
            createDecoratorExp('abc');
        } catch (e) {
            shouldThrowError = true;
        }
        expect(shouldThrowError).toBe(true);
    });

    test('createDecoratorExp第一个参数不能使用对象', () => {
        let shouldThrowError = false;
        try {
            // @ts-ignore
            createDecoratorExp({});
        } catch (e) {
            shouldThrowError = true;
        }
        expect(shouldThrowError).toBe(true);
    });

    test('createDecoratorExp第一个参数不能使用函数', () => {
        let shouldThrowError = false;
        try {
            // @ts-ignore
            createDecoratorExp(function () {});
        } catch (e) {
            shouldThrowError = true;
        }
        expect(shouldThrowError).toBe(true);
    });

    test('装饰器保留 AOT 形状，运行时执行直接报错', () => {
        class M extends Metadata {}
        const d = createDecoratorExp(M);

        expect(d.$$metadataClass).toBe(M);
        expect(d.$$isPlaceholderDecoratorExp).toBe(false);
        expect(() => d()(class A {}, { kind: cocoMvc.KindClass })).toThrow(
            '装饰器不应在运行时执行，请先使用 @cocojs/compiler 编译后再运行。'
        );
    });
});

describe('create-decorator-exp:createPlaceholderDecoratorExp', () => {
    let cocoMvc;
    let Metadata;
    let createPlaceholderDecoratorExp;
    let Application;
    let application;
    let target;
    let Target;
    let consoleWarnSpy;

    beforeEach(async () => {
        cocoMvc = await import('@cocojs/mvc');
        Metadata = cocoMvc.Metadata;
        createPlaceholderDecoratorExp = cocoMvc.createPlaceholderDecoratorExp;
        target = cocoMvc.target;
        Target = cocoMvc.Target;
        Application = cocoMvc.Application;
        application = new Application();
        cocoMvc.registerMvcApi(application);
        consoleWarnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        application.destructor();
        cocoMvc.getRegistry().clear();
        cocoMvc.cleanCache();
        cocoMvc.unregisterMvcApi();
        jest.resetModules();
        consoleWarnSpy.mockRestore();
    });

    test('一个元数据创建多个装饰器会报错', () => {
        let errorMsg = '';
        try {
            const d1 = createPlaceholderDecoratorExp();
            const d2 = createPlaceholderDecoratorExp();

            @d1.decorateSelf()
            @d2.decorateSelf()
            class M extends Metadata {}
        } catch (error) {
            errorMsg = error.message;
        }
        expect(errorMsg).toBe('CO10014：元数据类 M 创建了不止一个装饰器，每个元数据类只能创建一个对应的装饰器。');
    });

    test('2个占位的装饰器，相互装饰，也不会报错', () => {
        const d1 = createPlaceholderDecoratorExp();
        const d2 = createPlaceholderDecoratorExp();

        @d1.decorateSelf()
        @d2()
        @target([Target.Type.Class])
        class M extends Metadata {}

        @d2.decorateSelf()
        @d1()
        @target([Target.Type.Class])
        class M2 extends Metadata {}

        application.start();
    });

    test('placeholder 参数解析时合并 componentPostConstruct 选项', () => {
        const component = cocoMvc.component;
        const componentPostConstruct = jest.fn();
        const d = createPlaceholderDecoratorExp({ componentPostConstruct });

        @d.decorateSelf()
        @target([Target.Type.Class])
        class M extends Metadata {}

        @component()
        @d()
        class Button {}

        application.start();
        const button = application.getComponent(Button);

        expect(componentPostConstruct).toHaveBeenCalledTimes(1);
        expect(componentPostConstruct).toHaveBeenCalledWith(expect.any(M), application);
        expect(componentPostConstruct.mock.instances[0]).toBe(button);
    });

    test('使用了placeholder装饰器，但是装饰器本身没有调用decorateSelf函数，直接报错', () => {
        let errorMsg = '';
        const d = createPlaceholderDecoratorExp();
        @d()
        class M extends Metadata {}

        try {
            application.start();
        } catch (error) {
            errorMsg = error.message;
        }
        expect(errorMsg).toBe('CO10021：M 类存在一个占位装饰器，但是没有使用decorateSelf装饰器关联真正的元数据类。');
    });

    test('没有使用placeholder装饰器，但是装饰器本身也没有调用decorateSelf函数，需要打印警告信息', () => {
        createPlaceholderDecoratorExp();

        application.start();
        expect(consoleWarnSpy).toHaveBeenCalledWith(
            'CO10020：有一个占位装饰器没有使用decorateSelf关联具体的元数据类，如果不使用的话，直接删除这个装饰器。'
        );
    });

    test('decorateSelf 保留函数形状，运行时执行直接报错', () => {
        const d = createPlaceholderDecoratorExp();

        expect(typeof d.decorateSelf).toBe('function');
        expect(() => d.decorateSelf()(class M extends Metadata {}, { kind: cocoMvc.KindClass })).toThrow(
            'decorateSelf 不应在运行时执行，请先使用 @cocojs/compiler 编译后再运行。'
        );
    });
});
