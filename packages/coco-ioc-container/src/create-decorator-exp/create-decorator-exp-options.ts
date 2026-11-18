/**
 * 创建装饰器表达式的选项
 */
import type Metadata from '../metadata/instantiate-one-metadata';
import type Application from '../application';
import { Field, Kind, KindGetter, KindMethod, KindField } from './decorator-context';

/**
 * @public
 * @param metadata - 元数据实例对象
 * @param application - 全局的application对象
 */
type ComponentClassPostConstructFn = (metadata: Metadata, application: Application) => void;
/**
 * @public
 * @param metadata - 元数据实例对象
 * @param application - 全局的application对象
 * @param target - 被装饰字段或方法
 */
type ComponentFieldPostConstructFn = (
    metadata: Metadata,
    application: Application,
    target: { name: Field; kind: typeof KindField }
) => void;
/**
 * @public
 */
type ComponentMethodPostConstructFn = (
    metadata: Metadata,
    application: Application,
    target: { name: Field; kind: typeof KindMethod }
) => void;
type ComponentGetterPostConstructFn = (
    metadata: Metadata,
    application: Application,
    target: { name: Field; kind: typeof KindGetter }
) => void;

type ComponentPostConstruct =
    | ComponentClassPostConstructFn
    | ComponentMethodPostConstructFn
    | ComponentFieldPostConstructFn
    | ComponentGetterPostConstructFn;

interface CreateDecoratorExpOption {
    /**
     * 类实例化之后，会调用类的装饰器的componentPostConstruct做自定义的处理
     * @param metadata 装饰器参数实例化的元数据实例
     * @param application 全局application对象
     * @param field 被装饰的field名
     * @returns
     */
    componentPostConstruct?: ComponentPostConstruct;
}

// 与 AOT 注册表一样跨运行时模块实例共享，确保绑定方能读取创建方记录的选项
const decoratorOptionsKey = Symbol.for('coco.decoratorOptions');
const globalObject = globalThis as any;
if (!globalObject[decoratorOptionsKey]) {
    globalObject[decoratorOptionsKey] = {
        metadata: new Map(),
        placeholder: new Map(),
        placeholderClassMap2RealMetadataClass: new Map(),
    };
}
// 元数据类 <--> 装饰器选项
const metadataDecoratorOptions: Map<Class<any>, CreateDecoratorExpOption> = globalObject[decoratorOptionsKey].metadata;
// 占位的元数据类 <--> 装饰器选项
const placeholderDecoratorOptions: Map<Class<any>, CreateDecoratorExpOption> = globalObject[decoratorOptionsKey]
    .placeholder;
// 占位的元数据类 -> 真实的元数据类
const placeholderClassMap2RealMetadataClass: Map<Class<any>, Class<any>> = globalObject[decoratorOptionsKey]
    .placeholderClassMap2RealMetadataClass;
// 创建后未使用且未绑定真实元数据类的占位元数据类
const notCalledDecorateSelfPlaceholderClassList: Class<any>[] = [];

// 记录创建装饰器表达式的选项
function addCreateDecoratorOption(
    isPlaceholderExp: boolean,
    metadataClass: Class<any>,
    options: CreateDecoratorExpOption = null
) {
    if (isPlaceholderExp) {
        // 是占位的元数据表达式，那么先临时记录到placeholderDecoratorOptions中，后续知道占位元数据类和真正的元数据类的映射关系后再保存到metadataDecoratorOptions中
        placeholderDecoratorOptions.set(metadataClass, options);
    } else {
        // 不是占位的元数据表达式，那么直接保存在metadataDecoratorOptions中
        metadataDecoratorOptions.set(metadataClass, options);
    }
}

// 记录占位的元数据类和真实的元数据类之间的映射
function addPlaceholderClassToRealMetadataClassRelation(placeholderClass: Class<any>, realMetadataClass: Class<any>) {
    placeholderClassMap2RealMetadataClass.set(placeholderClass, realMetadataClass);
}

function mergePlaceholderClass2RealMetadataClassRelation() {
    for (const [placeholderClass, decoratorOptions] of placeholderDecoratorOptions.entries()) {
        const realMetadataClass = placeholderClassMap2RealMetadataClass.get(placeholderClass);
        if (realMetadataClass) {
            addCreateDecoratorOption(false, realMetadataClass, decoratorOptions);
        } else {
            notCalledDecorateSelfPlaceholderClassList.push(placeholderClass);
        }
    }
}

function getPlaceholderClassMap2RealMetadataClass() {
    return placeholderClassMap2RealMetadataClass;
}

function getCreateDecoratorOption(metadataClass: Class<any>) {
    return metadataDecoratorOptions.get(metadataClass);
}

function getNotCalledDecorateSelfPlaceholderClassList() {
    return notCalledDecorateSelfPlaceholderClassList;
}

function clear() {
    metadataDecoratorOptions.clear();
    placeholderDecoratorOptions.clear();
    // 占位关联由 AOT 模块加载时建立，不随 Application 销毁清除
    notCalledDecorateSelfPlaceholderClassList.length = 0;
}

export {
    type CreateDecoratorExpOption,
    addCreateDecoratorOption,
    addPlaceholderClassToRealMetadataClassRelation,
    mergePlaceholderClass2RealMetadataClassRelation,
    getPlaceholderClassMap2RealMetadataClass,
    getCreateDecoratorOption,
    clear,
    getNotCalledDecorateSelfPlaceholderClassList,
};
