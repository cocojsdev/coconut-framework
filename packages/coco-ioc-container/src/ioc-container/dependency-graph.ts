/**
 * 依赖图
 * 框架禁止构造函数依赖注入发生依赖循环
 */
import IocComponentDefinition, { IocComDef } from './ioc-component-definition.ts';
import { createDiagnose, DiagnoseCode, printDiagnose, stringifyDiagnose } from 'shared';

enum InjectType {
    'constructor' = 'c',
    'autowired' = 'a'
}

class DependencyGraph {
    // 创建中的ioc组件定义
    private creating = new Set<IocComDef<any>>();
    // 已经完成newComponent的ioc组件
    private earlyCreate = new Set<IocComDef<any>>();
    // 当前实例化路径
    private stack: Array<{ targetDef: IocComDef<any>; instantiateDef: IocComDef<any>, injectType?: InjectType }> = [];

    private injectStr (type?: InjectType) {
        const s = type === InjectType.constructor ? '-c->' : type ===  InjectType.autowired ? '-a->' : '';
        return s ? `${s} ` : s;
    }

    addDependency(targetDefinition: IocComDef<any>, instantiateDefinition: IocComDef<any>, injectType?: InjectType) {
        // console.info('addDep', instantiateDefinition.cls.name);
        if (
            this.creating.has(instantiateDefinition) &&
            (!instantiateDefinition.isSingleton || !this.earlyCreate.has(instantiateDefinition))
        ) {
            const fullStack = [
                ...this.stack,
                { targetDef: targetDefinition, instantiateDef: instantiateDefinition, injectType },
            ];
            const loopDependencyInfo = fullStack
                .map(
                    (i) =>
                        `${this.injectStr(i.injectType)}${i.instantiateDef.cls.name}${i.targetDef !== i.instantiateDef ? `{${i.targetDef.cls.name}}` : ''}`
                )
                .join(' ');
                const diagnose = createDiagnose(
                    DiagnoseCode.CO10013,
                    loopDependencyInfo,
                );
                throw new Error(stringifyDiagnose(diagnose));
        }
        this.creating.add(instantiateDefinition);
        this.stack.push({ instantiateDef: instantiateDefinition, targetDef: targetDefinition, injectType });
    }

    removeDependency(targetDefinition: IocComDef<any>, instantiateDefinition: IocComDef<any>) {
        // console.info('rmDep', instantiateDefinition.cls.name);
        const now = this.stack.pop();
        if (now.targetDef !== targetDefinition || now.instantiateDef !== instantiateDefinition) {
            throw new Error();
        }
        this.earlyCreate.delete(instantiateDefinition);
        this.creating.delete(instantiateDefinition);
    }

    makeEarlyCreated(instantiateDefinition: IocComDef<any>) {
        // console.info('mkEarly', instantiateDefinition.cls.name);
        if (!this.creating.has(instantiateDefinition)) {
            throw new Error('没有创建就调用了makeEarlyCreated，是一个bug');
        }
        this.earlyCreate.add(instantiateDefinition);
    }
}

export { InjectType }
export default DependencyGraph
