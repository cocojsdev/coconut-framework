import * as ts from 'typescript';
import { createAotTransformerFactory } from './aot-transformer.ts';

/**
 * AOT 转换工具工厂函数
 * @param idPrefix id前缀
 * @param addConstructorInjectImportStmt 生成运行时导入语句时使用的包名
 */
function transformerFactory(
    idPrefix: string = '',
    addConstructorInjectImportStmt?: 'coco-ioc-container' | '@cocojs/mvc'
): ts.TransformerFactory<ts.SourceFile> {
    return createAotTransformerFactory({ idPrefix, addConstructorInjectImportStmt });
}

export default transformerFactory;
