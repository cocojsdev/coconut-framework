describe('create-decorator-exp:createDecoratorExp', () => {
    let cocoMvc;
    let Metadata;
    let Application;
    let application;
    let createDecoratorExp;
    let metadataFor;

    beforeEach(async () => {
        cocoMvc = await import('@cocojs/mvc');
        Metadata = cocoMvc.Metadata;
        Application = cocoMvc.Application;
        application = new Application();
        createDecoratorExp = cocoMvc.createDecoratorExp;
        metadataFor = cocoMvc.metadataFor;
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

    test('和占位装饰器使用同一个元数据类创建装饰器，会报错', () => {
        let errorMsg = '';

        const d = createDecoratorExp();
        @metadataFor(d)
        @d()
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

    test('第一个参数可以省略，直接传选项对象创建占位装饰器', () => {
        const d = createDecoratorExp({ componentPostConstruct: () => {} });

        expect(d.$$isPlaceholderDecoratorExp).toBe(true);
        expect(d.$$placeholderMetadataClass).toBe(d.$$metadataClass);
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

describe('create-decorator-exp:createDecoratorExp placeholder', () => {
    let cocoMvc;
    let Metadata;
    let createDecoratorExp;
    let metadataFor;
    let Application;
    let application;
    let target;
    let Target;
    let consoleWarnSpy;

    beforeEach(async () => {
        cocoMvc = await import('@cocojs/mvc');
        Metadata = cocoMvc.Metadata;
        createDecoratorExp = cocoMvc.createDecoratorExp;
        metadataFor = cocoMvc.metadataFor;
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
            const d1 = createDecoratorExp();
            const d2 = createDecoratorExp();

            @metadataFor(d1)
            @metadataFor(d2)
            class M extends Metadata {}
        } catch (error) {
            errorMsg = error.message;
        }
        expect(errorMsg).toBe('CO10014：元数据类 M 创建了不止一个装饰器，每个元数据类只能创建一个对应的装饰器。');
    });

    test('2个占位的装饰器，相互装饰，也不会报错', () => {
        const d1 = createDecoratorExp();
        const d2 = createDecoratorExp();

        @metadataFor(d1)
        @d2()
        @target([Target.Type.Class])
        class M extends Metadata {}

        @metadataFor(d2)
        @d1()
        @target([Target.Type.Class])
        class M2 extends Metadata {}

        application.start();
    });

    test('placeholder 参数解析时合并 componentPostConstruct 选项', () => {
        const component = cocoMvc.component;
        const componentPostConstruct = jest.fn();
        const d = createDecoratorExp({ componentPostConstruct });

        @metadataFor(d)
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

    test('使用了placeholder装饰器，但是装饰器本身没有使用metadataFor关联，直接报错', () => {
        let errorMsg = '';
        const d = createDecoratorExp();
        @d()
        class M extends Metadata {}

        try {
            application.start();
        } catch (error) {
            errorMsg = error.message;
        }
        expect(errorMsg).toBe('CO10021：M 类存在一个占位装饰器，但是没有使用metadataFor装饰器关联真正的元数据类。');
    });

    test('没有使用placeholder装饰器，但是装饰器本身也没有使用metadataFor关联，需要打印警告信息', () => {
        createDecoratorExp();

        application.start();
        expect(consoleWarnSpy).toHaveBeenCalledWith(
            'CO10020：有一个占位装饰器没有使用metadataFor关联具体的元数据类，如果不使用的话，直接删除这个装饰器。'
        );
    });

    test('metadataFor 保留装饰器形状，运行时执行直接报错', () => {
        const d = createDecoratorExp();

        expect(() => metadataFor(d)(class M extends Metadata {}, { kind: cocoMvc.KindClass })).toThrow(
            'metadataFor 不应在运行时执行，请先使用 @cocojs/compiler 编译后再运行。'
        );
    });
});
