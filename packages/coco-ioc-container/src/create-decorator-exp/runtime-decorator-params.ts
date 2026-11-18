import { type Field, type Kind } from './decorator-context';
import type { UserDecoratorParams } from './user-decorator-params';
import {
    getNotCalledDecorateSelfPlaceholderClassList,
    getPlaceholderClassMap2RealMetadataClass,
} from './create-decorator-exp-options';
import { createDiagnose, DiagnoseCode, stringifyDiagnose } from 'shared';
import { isCocoClass } from '../share/util.ts';

/**
 * AOT 注册参数解析完成后的运行时装饰器参数。
 */
export type RuntimeDecoratorParams = {
    metadataKind: Kind;
    metadataClass: Class<any>;
    metadataParam: any;
    /**
     * 如果metadataKind是'class'，field是undefined
     * 如果metadataKind是'method'\'field'，field就是对应的函数名或字段名
     * TODO: 测试是否支持Symbol类型
     */
    field?: Field;
};

export function createRuntimeDecoratorParams(
    userDecoratorParams: Map<Class<any>, UserDecoratorParams[]>
): Map<Class<any>, RuntimeDecoratorParams[]> {
    const runtimeDecoratorParams: Map<Class<any>, RuntimeDecoratorParams[]> = new Map();
    const placeholderClassMap2RealMetadataClass = getPlaceholderClassMap2RealMetadataClass();
    const notCalledDecorateSelfPlaceholderClassList = getNotCalledDecorateSelfPlaceholderClassList();

    // 基于userDecoratorParams生成runtimeDecoratorParams，并将其中的占位元数据类替换为真实元数据类
    for (const [cls, params] of userDecoratorParams) {
        runtimeDecoratorParams.set(
            cls,
            params.map((p) => {
                if (p.isPlaceholderDecoratorExp) {
                    const realClass = placeholderClassMap2RealMetadataClass.get(p.metadataClass);
                    if (!realClass) {
                        throw new Error(stringifyDiagnose(createDiagnose(DiagnoseCode.CO10021, cls.name)));
                    }
                    return {
                        metadataKind: p.metadataKind,
                        metadataClass: realClass,
                        metadataParam: p.metadataParam,
                        field: p.field,
                    };
                }
                return {
                    metadataKind: p.metadataKind,
                    metadataClass: p.metadataClass,
                    metadataParam: p.metadataParam,
                    field: p.field,
                };
            })
        );
    }

    if (__DEV__) {
        notCalledDecorateSelfPlaceholderClassList.forEach(() => {
            console.warn(stringifyDiagnose(createDiagnose(DiagnoseCode.CO10020)));
        });
    }

    for (const [beDecoratedCls, params] of runtimeDecoratorParams.entries()) {
        for (const p of params) {
            if (!p.metadataClass) {
                throw new Error(
                    `组件 ${beDecoratedCls?.name} 的装饰器没有对应的元数据类，请确认装饰器由 createDecoratorExp 创建。`
                );
            }
        }
        if (!isCocoClass(beDecoratedCls)) {
            throw new Error(
                `所有被装饰器的对象${beDecoratedCls?.name}必须都是类或者类字段或类方法，且必须存在静态$$id字段。`
            );
        }
    }

    return runtimeDecoratorParams;
}
