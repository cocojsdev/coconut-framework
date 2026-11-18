const { compileTs } = require('./_helper');

function getOutput(result) {
    return Object.values(result).join('\n');
}

describe('AOT 装饰器转换', () => {
    it('删除装饰器并原样保留装饰器参数表达式', () => {
        const result = compileTs({
            'index.ts': `
                const config = { name: 'button' };
                @logged(config)
                class Button {}
            `,
        });

        const output = getOutput(result);
        expect(output).not.toContain('@logged');
        expect(output).toContain('import { registerComponent } from "@cocojs/mvc"');
        expect(output).toContain('registerComponent(Button, [');
        expect(output).toContain('metadataClass: logged.$$metadataClass');
        expect(output).toContain('metadataParam: config');
        expect(output).toContain('isPlaceholderDecoratorExp: logged.$$isPlaceholderDecoratorExp');
    });

    it('把 decorateSelf 转换为元数据类绑定和注册调用', () => {
        const result = compileTs({
            'index.ts': `
                const param = ['class'];
                @target.decorateSelf(param)
                class TargetMetadata {}
            `,
        });

        const output = getOutput(result);
        expect(output).not.toContain('@target.decorateSelf');
        expect(output).toContain('import { bindPlaceholderMetadataClass } from "@cocojs/mvc"');
        expect(output).toContain('bindPlaceholderMetadataClass(target, TargetMetadata);');
        expect(output).toContain('metadataClass: TargetMetadata, metadataParam: param');
        expect(output).toContain('isPlaceholderDecoratorExp: false');
    });

    it('局部类的注册代码保留在原作用域内', () => {
        const result = compileTs({
            'index.ts': `
                function createComponent() {
                    @logged()
                    class Button {}
                    return Button;
                }
            `,
        });

        const output = getOutput(result);
        expect(output.indexOf('class Button')).toBeLessThan(output.indexOf('registerComponent(Button'));
        expect(output.indexOf('registerComponent(Button')).toBeLessThan(output.indexOf('return Button'));
    });
});
