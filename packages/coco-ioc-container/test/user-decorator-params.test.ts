describe('AOT registry', () => {
    let cocoMvc;
    let application;

    beforeEach(async () => {
        cocoMvc = await import('@cocojs/mvc');
        application = new cocoMvc.Application();
    });

    afterEach(() => {
        application.destructor();
        cocoMvc.getRegistry().clear();
        jest.resetModules();
    });

    test('registerComponent 保存原始注册参数', () => {
        class Button {}
        class ButtonMetadata {}
        const params = [
            {
                metadataKind: cocoMvc.KindClass,
                metadataClass: ButtonMetadata,
                metadataParam: { name: 'button' },
                isPlaceholderDecoratorExp: false,
            },
        ];

        cocoMvc.registerComponent(Button, params);

        expect(cocoMvc.getRegistry().get(Button)).toBe(params);
    });

    test('先注册再绑定时，initDecoratorParamModule 替换占位元数据类', () => {
        const d = cocoMvc.createPlaceholderDecoratorExp();
        class RealMetadata extends cocoMvc.Metadata {}
        class Button {
            static $$id = 'Button';
        }
        const placeholderClass = d.$$metadataClass;
        cocoMvc.registerComponent(Button, [
            {
                metadataKind: cocoMvc.KindClass,
                metadataClass: placeholderClass,
                metadataParam: 'param',
                isPlaceholderDecoratorExp: true,
            },
        ]);
        cocoMvc.bindPlaceholderMetadataClass(d, RealMetadata);

        const userDecoratorParams = cocoMvc.getRegistry();
        expect(userDecoratorParams.get(Button)[0].metadataClass).toBe(placeholderClass);

        const runtimeDecoratorParams = cocoMvc.initDecoratorParamModule();

        expect(runtimeDecoratorParams.get(Button)[0]).toEqual({
            metadataKind: cocoMvc.KindClass,
            metadataClass: RealMetadata,
            metadataParam: 'param',
            field: undefined,
        });
    });

    test('先绑定再注册时，userDecoratorParams仍保存占位类，initDecoratorParamModule 统一替换', () => {
        const d = cocoMvc.createPlaceholderDecoratorExp();
        class RealMetadata extends cocoMvc.Metadata {}
        class Button {
            static $$id = 'Button';
        }
        const placeholderClass = d.$$metadataClass;
        cocoMvc.bindPlaceholderMetadataClass(d, RealMetadata);
        cocoMvc.registerComponent(Button, [
            {
                metadataKind: cocoMvc.KindClass,
                metadataClass: d.$$metadataClass,
                metadataParam: undefined,
                isPlaceholderDecoratorExp: true,
            },
        ]);

        const userDecoratorParams = cocoMvc.getRegistry();
        expect(userDecoratorParams.get(Button)[0].metadataClass).toBe(placeholderClass);

        const runtimeDecoratorParams = cocoMvc.initDecoratorParamModule();

        expect(d.$$metadataClass).toBe(placeholderClass);
        expect(placeholderClass).not.toHaveProperty('$$realMetadataClass');
        expect(runtimeDecoratorParams.get(Button)[0].metadataClass).toBe(RealMetadata);
    });

    test('Application.start 不为了收集元数据实例化业务类', () => {
        const component = cocoMvc.component;
        const constructorSpy = jest.fn();
        @component()
        class Button {
            constructor() {
                constructorSpy();
            }
        }

        application.start();
        expect(constructorSpy).not.toHaveBeenCalled();

        application.getComponent(Button);
        expect(constructorSpy).toHaveBeenCalledTimes(1);
    });
});
