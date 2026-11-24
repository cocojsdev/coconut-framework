import type { DecoratorExp } from '../create-decorator-exp';

/**
 * 声明被装饰类是某个装饰器表达式的元数据类。
 * 由 AOT 编译器转换为 bindPlaceholderMetadataClass 调用，不应在运行时执行。
 * @public
 */
function metadataFor(_decoratorExp: DecoratorExp) {
    return function (_beDecoratedCls: any, _context: any) {
        // metadataFor 正常应由 AOT 编译期转换为 bindPlaceholderMetadataClass 调用，
        // 运行到这里说明代码未经 @cocojs/compiler 编译。
        throw new Error('metadataFor 不应在运行时执行，请先使用 @cocojs/compiler 编译后再运行。');
    };
}

export default metadataFor;
