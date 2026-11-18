import {
    type Context,
    type Decorator,
} from './decorator-context';
import { isSubClassOf } from '../share/util';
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
    $$metadataClass?: Class<any>;
    /** 是否是占位装饰器 */
    $$isPlaceholderDecoratorExp?: boolean;
}
interface DecoratorExpWithDecoratorSelf<T extends any> {
    (userParam?: T): Decorator<DecoratorContext>;
    decorateSelf: (userParam?: T) => Decorator<DecoratorContext>;
    /** 占位元数据类，initDecoratorParamModule 据此查找真实元数据类 */
    $$metadataClass?: Class<any>;
    /** 是否是占位装饰器 */
    $$isPlaceholderDecoratorExp?: boolean;
    /** 占位元数据类引用，供 bindPlaceholderMetadataClass 建立映射 */
    $$placeholderMetadataClass?: Class<any>;
}

function createDecoratorExpFactory() {
    return function <UserParam, C extends Context>(
        isPlaceholderExp: boolean,
        metadataClass: MetadataClass<any>,
        option?: CreateDecoratorExpOption
    ): DecoratorExp | DecoratorExpWithDecoratorSelf<any> {
        addCreateDecoratorOption(isPlaceholderExp, metadataClass, option);
        if (!isPlaceholderExp) {
            checkIfMetadataCreateMoreThenOneDecorator(metadataClass);
        }

        function decorateSelf(userParam: UserParam) {
            return function (_beDecoratedCls: any, _context: C) {
                throw new Error('decorateSelf 不应在运行时执行，请先使用 @cocojs/compiler 编译后再运行。');
            };
        }

        function doCreateDecoratorExp(userParam: UserParam) {
            return function (_beDecoratedCls, _context: C) {
                throw new Error('装饰器不应在运行时执行，请先使用 @cocojs/compiler 编译后再运行。');
            };
        }

        if (isPlaceholderExp) {
            doCreateDecoratorExp.decorateSelf = decorateSelf;
        }
        return doCreateDecoratorExp;
    };
}

const doCreateDecoratorExp = createDecoratorExpFactory();

/**
 * 使用元数据类创建一个装饰器函数
 * 适用于装饰器不装饰自己元数据类的场景
 * @public
 */
function createDecoratorExp(metadataCls: Class<any>, option?: CreateDecoratorExpOption): DecoratorExp {
    if (!isSubClassOf(metadataCls, Metadata)) {
        throw new Error(stringifyDiagnose(createDiagnose(DiagnoseCode.CO10018, metadataCls?.name)));
    }
    const decoratorExp = doCreateDecoratorExp(false, metadataCls, option) as DecoratorExp;
    decoratorExp.$$metadataClass = metadataCls;
    decoratorExp.$$isPlaceholderDecoratorExp = false;
    return decoratorExp;
}

/**
 * 创建一个未绑定元数据的装饰器表达式
 * 需要在正式的元数据类上添加decorateSelf装饰器来关联真实的元数据类，装饰器到其他类的使用方式和createDecoratorExp是一致的。
 * 适用于装饰器装饰自己元数据类的场景
 * @public
 */
function createPlaceholderDecoratorExp<T>(option?: CreateDecoratorExpOption): DecoratorExpWithDecoratorSelf<T> {
    // 先提供一个默认的元数据类，再替换为真实的元数据类
    class PlaceholderMetadata extends Metadata {}
    const decoratorExp = doCreateDecoratorExp(true, PlaceholderMetadata, option) as DecoratorExpWithDecoratorSelf<T>;
    decoratorExp.$$metadataClass = PlaceholderMetadata;
    decoratorExp.$$isPlaceholderDecoratorExp = true;
    decoratorExp.$$placeholderMetadataClass = PlaceholderMetadata;
    return decoratorExp;
}

/**
 * 建立占位元数据类与真实元数据类的关联。
 * 由 AOT 编译器生成的代码调用。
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
    createPlaceholderDecoratorExp,
    createDecoratorExpFactory,
    bindPlaceholderMetadataClass,
};
