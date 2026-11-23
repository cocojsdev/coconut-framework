import { type Context, type Decorator } from './decorator-context';
import { isPlainObject, isSubClassOf } from '../share/util';
import {
    addCreateDecoratorOption,
    addPlaceholderClassToRealMetadataClassRelation,
    type CreateDecoratorExpOption,
} from './create-decorator-exp-options';
import { createDiagnose, DiagnoseCode, stringifyDiagnose } from 'shared';
import Metadata from '../metadata/instantiate-one-metadata';

const createdDecoratorSetKey = Symbol.for('coco.createdDecoratorMetadataSet');
const globalObject = globalThis as any;
if (!globalObject[createdDecoratorSetKey]) {
    globalObject[createdDecoratorSetKey] = new Set();
}
const createdDecoratorMetadataSet: Set<Class<any>> = globalObject[createdDecoratorSetKey];

function checkIfMetadataCreateMoreThenOneDecorator(metadataClass: Class<any>) {
    if (!createdDecoratorMetadataSet.has(metadataClass)) {
        createdDecoratorMetadataSet.add(metadataClass);
    } else {
        throw new Error(stringifyDiagnose(createDiagnose(DiagnoseCode.CO10014, metadataClass.name)));
    }
}

interface DecoratorExp {
    (userParam?: any): Decorator<DecoratorContext>;
    /** 装饰器对应的元数据类，AOT 编译产物通过 `<装饰器标识符>.$$metadataClass` 引用 */
    $$metadataClass: Class<any>;
    /** 是否是占位装饰器 */
    $$isPlaceholderDecoratorExp: boolean;
}
interface DecoratorExpWithDecoratorSelf<T extends any> {
    (userParam?: T): Decorator<DecoratorContext>;
    decorateSelf: (userParam?: T) => Decorator<DecoratorContext>;
    /** 占位元数据类，initDecoratorParamModule 据此查找真实元数据类 */
    $$metadataClass: Class<any>;
    /** 是否是占位装饰器 */
    $$isPlaceholderDecoratorExp: boolean;
    /** 占位元数据类引用，供 bindPlaceholderMetadataClass 建立映射 */
    $$placeholderMetadataClass: Class<any>;
}

function createDecoratorExpFactory() {
    return function <UserParam, C extends Context>(
        isPlaceholderExp: boolean,
        metadataClass: MetadataClass<any>,
        option?: CreateDecoratorExpOption
    ): DecoratorExp | DecoratorExpWithDecoratorSelf<any> {
        addCreateDecoratorOption(isPlaceholderExp, metadataClass, option);
        // TODO: 这里只校验直接创建装饰器的元数据类，可能遗漏占位装饰器绑定的元数据类；
        // 应改为在计算出所有运行时装饰器表达式及其元数据类之后统一校验。
        if (!isPlaceholderExp) {
            checkIfMetadataCreateMoreThenOneDecorator(metadataClass);
        }

        function doCreateDecoratorExp(userParam: UserParam) {
            return function (_beDecoratedCls, _context: C) {
                // 普通装饰器表达式正常应由 AOT 编译期转换为 registerComponent 注册代码，
                // 运行到这里说明代码未经 @cocojs/compiler 编译。
                throw new Error('装饰器不应在运行时执行，请先使用 @cocojs/compiler 编译后再运行。');
            };
        }

        if (isPlaceholderExp) {
            function decorateSelf(userParam: UserParam) {
                return function (_beDecoratedCls: any, _context: C) {
                    // decorateSelf 正常应由 AOT 编译期转换为 registerComponent 和
                    // bindPlaceholderMetadataClass 调用，运行到这里说明代码未经 @cocojs/compiler 编译。
                    throw new Error('decorateSelf 不应在运行时执行，请先使用 @cocojs/compiler 编译后再运行。');
                };
            }

            const placeholderExp = doCreateDecoratorExp as unknown as DecoratorExpWithDecoratorSelf<any>;
            placeholderExp.decorateSelf = decorateSelf;
            placeholderExp.$$metadataClass = metadataClass;
            placeholderExp.$$isPlaceholderDecoratorExp = true;
            placeholderExp.$$placeholderMetadataClass = metadataClass;
            return placeholderExp;
        } else {
            const decoratorExp = doCreateDecoratorExp as unknown as DecoratorExp;
            decoratorExp.$$metadataClass = metadataClass;
            decoratorExp.$$isPlaceholderDecoratorExp = false;
            return decoratorExp;
        }
    };
}

const doCreateDecoratorExp = createDecoratorExpFactory();

/**
 * 使用元数据类创建一个装饰器函数。
 * 第一个参数传元数据类时直接绑定该元数据类；
 * 不传元数据类时创建占位装饰器，可以直接把选项对象作为唯一参数传入，
 * 之后需要在正式的元数据类上添加decorateSelf装饰器来关联真实的元数据类。
 * @public
 */
function createDecoratorExp(metadataCls: Class<any>, option?: CreateDecoratorExpOption): DecoratorExp;
function createDecoratorExp<T>(option?: CreateDecoratorExpOption): DecoratorExpWithDecoratorSelf<T>;
function createDecoratorExp<T>(
    metadataClsOrOption?: Class<any> | CreateDecoratorExpOption,
    option?: CreateDecoratorExpOption
): DecoratorExp | DecoratorExpWithDecoratorSelf<T> {
    if (typeof metadataClsOrOption === 'function') {
        const metadataCls = metadataClsOrOption;
        if (!isSubClassOf(metadataCls, Metadata)) {
            throw new Error(stringifyDiagnose(createDiagnose(DiagnoseCode.CO10018, metadataCls?.name)));
        }
        return doCreateDecoratorExp(false, metadataCls, option) as DecoratorExp;
    } else {
        if (metadataClsOrOption !== undefined && !isPlainObject(metadataClsOrOption)) {
            throw new Error(
                stringifyDiagnose(createDiagnose(DiagnoseCode.CO10018, (metadataClsOrOption as any)?.name))
            );
        }
        // 先提供一个默认的元数据类，再通过 decorateSelf 替换为真实的元数据类
        class PlaceholderMetadata extends Metadata {}
        return doCreateDecoratorExp(true, PlaceholderMetadata, metadataClsOrOption) as DecoratorExpWithDecoratorSelf<T>;
    }
}

/**
 * 建立占位元数据类与真实元数据类的关联。
 * 由 `@X.decorateSelf(...)` 经 AOT 编译后调用。
 * @public
 */
function bindPlaceholderMetadataClass(
    decoratorExp: DecoratorExpWithDecoratorSelf<any>,
    metadataClass: Class<any>
): void {
    addPlaceholderClassToRealMetadataClassRelation(decoratorExp.$$placeholderMetadataClass, metadataClass);
    checkIfMetadataCreateMoreThenOneDecorator(metadataClass);
}

export {
    type Decorator,
    type DecoratorExp,
    type DecoratorExpWithDecoratorSelf,
    createDecoratorExp,
    createDecoratorExpFactory,
    bindPlaceholderMetadataClass,
};
