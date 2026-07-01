describe('@controller装饰器', () => {
    let cocoMvc;
    let Application;
    let application;
    let component;
    let Controller;
    let controller;
    let consoleErrorSpy;
    beforeEach(async () => {
        consoleErrorSpy = jest.spyOn(console, 'error');
        consoleErrorSpy.mockImplementation(() => {});
        jest.resetModules();
        cocoMvc = await import('@cocojs/mvc');
        Application = cocoMvc.Application;
        Controller = cocoMvc.Controller;
        component = cocoMvc.component;
        controller = cocoMvc.controller;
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

    test('支持通过id获取Controller类', () => {
        application.start();
        const cls = application.getMetaClassById('Controller');
        expect(cls).toBe(Controller);
    });

    test('@controller装饰器不能装饰在字段上', () => {
        @component()
        class Button {
            @controller('field')
            field: string;
        }

        application.start();
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            'CO10005：%s 类 %s 字段上field装饰器 %s 只能用于装饰%s',
            'Button',
            'field',
            '@controller',
            'class'
        );
    });

    test('@controller装饰器不能装饰在method上', () => {
        @component()
        class Button {
            @controller('field')
            getName() {}
        }

        application.start();
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            'CO10006：%s 类 %s 方法上method装饰器 %s 只能用于装饰%s',
            'Button',
            'getName',
            '@controller',
            'class'
        );
    });
});
