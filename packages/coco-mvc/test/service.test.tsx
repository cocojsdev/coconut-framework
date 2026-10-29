describe('@service装饰器', () => {
    let cocoMvc;
    let Application;
    let application;
    let component;
    let Service;
    let service;
    let consoleErrorSpy;
    beforeEach(async () => {
        consoleErrorSpy = jest.spyOn(console, 'error');
        consoleErrorSpy.mockImplementation(() => {});
        jest.resetModules();
        cocoMvc = await import('@cocojs/mvc');
        Application = cocoMvc.Application;
        Service = cocoMvc.Service;
        component = cocoMvc.component;
        service = cocoMvc.service;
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

    test('支持通过id获取Service类', () => {
        application.start();
        const cls = application.getMetaClassById('Service');
        expect(cls).toBe(Service);
    });

    test('@service装饰器不能装饰在字段上', () => {
        @component()
        class Button {
            @service('field')
            field: string;
        }

        application.start();
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            'CO10005：%s 类 %s 字段上field装饰器 %s 只能用于装饰%s',
            'Button',
            'field',
            '@service',
            'class'
        );
    });

    test('@service装饰器不能装饰在method上', () => {
        @component()
        class Button {
            @service('field')
            getName() {}
        }

        application.start();
        expect(consoleErrorSpy).toHaveBeenCalledWith(
            'CO10006：%s 类 %s 方法上method装饰器 %s 只能用于装饰%s',
            'Button',
            'getName',
            '@service',
            'class'
        );
    });
});
