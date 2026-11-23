/**
 * AOT 编译产物的全局注册表。
 *
 * 编译器在每个源文件末尾（或局部类声明所在作用域内）注入 registerComponent 调用，
 * 模块 import 时自动执行，保存原始装饰器参数（userDecoratorParams）。
 * initDecoratorParamModule 在 start 之前把userDecoratorParams转为运行时完整参数（runtimeDecoratorParams）。
 */
import type { Field, Kind } from './decorator-context';

/**
 * AOT 注册阶段的原始装饰器参数（userDecoratorParams）。
 * 与 RuntimeDecoratorParams 的区别：placeholder 装饰器的 metadataClass 可能是占位元数据类，
 * 需要 initDecoratorParamModule 替换后才能作为运行时参数（runtimeDecoratorParams）使用。
 */
export type UserDecoratorParams = {
    metadataKind: Kind;
    /** 普通装饰器为真实元数据类；placeholder 装饰器始终为占位元数据类 */
    metadataClass: Class<any>;
    metadataParam: any;
    field?: Field;
    /** 是否是占位装饰器，即 createDecoratorExp 未传元数据类时创建的装饰器 */
    isPlaceholderDecoratorExp: boolean;
};

/**
 * 注册表挂在 globalThis 上，保证同一个应用里多次加载运行时模块（例如 Jest 的 resetModules）
 * 时注册方和 Application 读取到同一份数据。
 * 每次调用时读取，避免框架 bundle 中生成的 registerComponent 调用先于模块级变量初始化执行。
 */
function getGlobalRegistry(): Map<Class<any>, UserDecoratorParams[]> {
    const registryKey = Symbol.for('coco.decoratorRegistry');
    const globalObject = globalThis as any;
    if (!globalObject[registryKey]) {
        globalObject[registryKey] = new Map();
    }
    return globalObject[registryKey];
}

/**
 * 全局静态注册函数。编译期由 coco-compiler 注入到每个源文件末尾。
 * 源码中类、字段、方法、getter 上的装饰器经 AOT 编译后统一转换为对它的调用，
 * 用于保存原始装饰器参数。
 * `@X.decorateSelf(...)` 除注册自身参数外，还会额外生成 bindPlaceholderMetadataClass 调用。
 * @public
 */
export function registerComponent(cls: Class<any>, params: UserDecoratorParams[]): void {
    getGlobalRegistry().set(cls, params);
}

/** 读取userDecoratorParams */
export function getRegistry(): Map<Class<any>, UserDecoratorParams[]> {
    return getGlobalRegistry();
}
