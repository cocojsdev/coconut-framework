describe('ioc-component-factory', () => {
    let cocoMvc;
    let Application;
    let application;
    let component;

    beforeEach(async () => {
        cocoMvc = await import('@cocojs/mvc');
        Application = cocoMvc.Application;
        component = cocoMvc.component;
        application = new Application();
    });

    afterEach(() => {
        cocoMvc.cleanCache();
        cocoMvc.unregisterMvcApi();
        application.destructor();
        jest.resetModules();
    });

    test('没有子类时实例化自身', () => {
        @component()
        class Parent {}

        application.start();

        expect(application.iocComponentDefinition.resolve(Parent).cls).toBe(Parent);
        expect(application.getComponent(Parent)).toBeInstanceOf(Parent);
    });

    test('只有一个子类时实例化子类', () => {
        @component()
        class Parent {}
        @component()
        class Child extends Parent {}

        application.start();

        expect(application.iocComponentDefinition.resolve(Parent).cls).toBe(Child);
        expect(application.getComponent(Parent)).toBeInstanceOf(Child);
    });

    test('存在多个子类时抛出异常', () => {
        @component()
        class Parent {}
        @component()
        class Child extends Parent {}
        @component()
        class Child1 extends Parent {}

        application.start();

        expect(() => application.iocComponentDefinition.resolve(Parent)).toThrow(
            'CO10009：实例化组件失败，Parent 类存在多个子类 Child,Child1，但没有使用@qualifier指定子类id'
        );
        expect(() => application.getComponent(Parent)).toThrow(
            'CO10009：实例化组件失败，Parent 类存在多个子类 Child,Child1，但没有使用@qualifier指定子类id'
        );
    });
});
