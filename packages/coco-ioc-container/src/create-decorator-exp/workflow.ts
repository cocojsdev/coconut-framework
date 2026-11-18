/**
 * 装饰器表达式模块的工作流
 */
import {
    getNotCalledDecorateSelfPlaceholderClassList,
    mergePlaceholderClass2RealMetadataClassRelation,
    clear as clearCreateDecoratorOptions,
} from './create-decorator-exp-options';
import { getRegistry } from './user-decorator-params';
import { createRuntimeDecoratorParams, type RuntimeDecoratorParams } from './runtime-decorator-params';

function initDecoratorParamModule(): Map<Class<any>, RuntimeDecoratorParams[]> {
    // start 时把userDecoratorParams解析为runtimeDecoratorParams并校验，覆盖 Application 构造后声明的局部类。
    const userDecoratorParams = getRegistry();
    const notCalledDecorateSelfPlaceholderClassList = getNotCalledDecorateSelfPlaceholderClassList();
    notCalledDecorateSelfPlaceholderClassList.length = 0;
    mergePlaceholderClass2RealMetadataClassRelation();
    const runtimeDecoratorParams = createRuntimeDecoratorParams(userDecoratorParams);

    // 注册表的职责是“待启动消费的注册信息”，解析完成后清空，避免重复消费上一次的注册
    userDecoratorParams.clear();
    return runtimeDecoratorParams;
}

function clearDecoratorParamModule() {
    clearCreateDecoratorOptions();
}

export { initDecoratorParamModule, clearDecoratorParamModule };
