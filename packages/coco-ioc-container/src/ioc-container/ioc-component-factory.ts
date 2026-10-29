import { type IocComDef } from './ioc-component-definition';
import type Application from '../application';
import { getCreateDecoratorOption } from '../create-decorator-exp/create-decorator-options';
import ConstructorInject from '../decorator/metadata/constructor-inject.ts';
import Autowired from '../decorator/metadata/autowired';
import { createDiagnose, DiagnoseCode, printDiagnose, stringifyDiagnose } from 'shared';
import Qualifier from '../decorator/metadata/qualifier';
import { KindField, KindGetter, KindMethod, type Field } from '../create-decorator-exp';
import DependencyGraph, { InjectType } from './dependency-graph.ts';

type ConstructOption = {
    classOrId: Class<any> | string;
    qualifier?: string;
};

type InheritedAutowiredField = {
    declaringClass: Class<any>;
    field: Field;
    autowired: Autowired;
    qualifier?: Qualifier;
};

enum InstantiateStage {
    // 在等待构造函数创建中
    WAITING_CTOR_ARGS = 'waitCtorArgs',
    // 刚new出来，componentPostConstruct已执行，autowired未注入
    UNINITIALIZED = 'uninitialized',
    // 初始化完毕：属性全部注入，init已执行，start未执行
    INITIALIZED = 'initialized',
}

class IocComponentFactory {
    // 单例构造函数和单例的映射关系
    singletonInstances: Map<Class<any>, any> = new Map();

    private newComponent<T>(application: Application, definition: IocComDef<T>, constructorArgs: any[]): T {
        const { cls, instantiateType } = definition;
        let component;
        if (instantiateType === 'new') {
            component = new cls(...constructorArgs);
        } else {
            const { configurationCls, method } = definition.methodInstantiateOpts;
            const configuration = new configurationCls();
            component = configuration[method]();
        }
        const metadatas = application.metadataRepository.getMetadataByClass(cls);
        if (metadatas) {
            const { classMetadata, methodMetadata, fieldMetadata, getterMetadata } = metadatas;
            for (const meta of classMetadata) {
                const option = getCreateDecoratorOption(meta.constructor as Class<any>);
                if (option) {
                    option.componentPostConstruct.call(component, meta, application);
                }
            }
            for (const [field, metaList] of fieldMetadata.entries()) {
                for (const meta of metaList) {
                    const option = getCreateDecoratorOption(meta.constructor as Class<any>);
                    if (option) {
                        option.componentPostConstruct.call(component, meta, application, {
                            name: field,
                            kind: KindField,
                        });
                    }
                }
            }
            for (const [method, metaList] of methodMetadata.entries()) {
                for (const meta of metaList) {
                    const option = getCreateDecoratorOption(meta.constructor as Class<any>);
                    if (option) {
                        option.componentPostConstruct.call(component, meta, application, {
                            name: method,
                            kind: KindMethod,
                        });
                    }
                }
            }
            for (const [getter, metaList] of getterMetadata.entries()) {
                for (const meta of metaList) {
                    const option = getCreateDecoratorOption(meta.constructor as Class<any>);
                    if (option) {
                        option.componentPostConstruct.call(component, meta, application, {
                            name: getter,
                            kind: KindGetter,
                        });
                    }
                }
            }
        }
        return component;
    }

    getComponents(application: Application, userOption: ConstructOption) {
        const dependencyGraph = new DependencyGraph();
        const targetClsInstanceMap = new Map<Class<any>, any>(); // 想要实例化的类与实例的映射关系
        const newCreateInstance: any[] = []; // 新建实例和对应的实例化类
        const newSingletonInstances: Map<Class<any>, any> = new Map(); // 新增的单例，最后要合并到singletonInstances
        const instantiateProcessStage = new Map<Class<any>, InstantiateStage>();

        const newAddStage = (cls: Class<any>, stage: InstantiateStage) => {
            if (instantiateProcessStage.has(cls)) {
                throw new Error(`第一次设置，不应该存在${cls.name}`);
            }
            instantiateProcessStage.set(cls, stage);
        };
        const updateStage = (cls: Class<any>, stage: InstantiateStage) => {
            if (!instantiateProcessStage.has(cls)) {
                throw new Error(`更新设置，应该存在${cls.name}`);
            }
            instantiateProcessStage.set(cls, stage);
        };

        // 完整的初始化一个组件
        const instantiateComponent = (opt: ConstructOption, injectType?: InjectType) => {
            const { classOrId } = opt;

            // 要实例化的类定义
            const targetDefinition = application.iocComponentDefinition.getDefinition(classOrId);
            if (!targetDefinition) {
                const diagnose = createDiagnose(
                    DiagnoseCode.CO10011,
                    typeof classOrId === 'string' ? classOrId : classOrId.name
                );
                throw new Error(stringifyDiagnose(diagnose));
            }
            let qualifier = opt.qualifier;
            if (!qualifier) {
                // 如果没有指定，尝试从配置中获取
                qualifier = application.propertiesConfig.getValue(`${targetDefinition.id}.qualifier`);
            }

            // 真正实例化的类定义
            const instantiateDefinition = application.iocComponentDefinition.resolve(classOrId, qualifier);
            // 尝试走缓存
            if (instantiateDefinition.isSingleton) {
                if (this.singletonInstances.has(instantiateDefinition.cls)) {
                    return this.singletonInstances.get(instantiateDefinition.cls);
                } else if (newSingletonInstances.has(instantiateDefinition.cls)) {
                    return newSingletonInstances.get(instantiateDefinition.cls);
                }
            } else {
                // prototype下
                // TODO: 这里有问题，因为prototype模式下应该再次实例化，那么需要判断是否存在闭环
                if (instantiateProcessStage.has(targetDefinition.cls)) {
                    return targetClsInstanceMap.get(targetDefinition.cls);
                }
            }

            dependencyGraph.addDependency(targetDefinition, instantiateDefinition, injectType);
            // newAddStage(targetDefinition.cls, InstantiateStage.WAITING_CTOR_ARGS);
            // 没有缓存，只能真的创建了
            const constructorArgs = [];
            const constructorInject = application.metadataRepository.listClassKindMetadata(
                instantiateDefinition.cls,
                ConstructorInject
            );
            if (constructorInject.length === 1) {
                const constructorInjectParams = (constructorInject[0] as ConstructorInject).value;
                for (const dependencyCls of constructorInjectParams) {
                    if (dependencyCls === undefined) {
                        constructorArgs.push(undefined);
                    } else {
                        const depInstance = instantiateComponent(
                            {
                                classOrId: dependencyCls,
                            },
                            InjectType.constructor
                        );
                        constructorArgs.push(depInstance);
                    }
                }
            } else if (constructorInject.length > 1) {
                throw new Error(`${targetDefinition.cls.name}存在不止一个@constructorInject装饰器`);
            }

            // 2. 实例化，同时执行componentPostConstruct
            const instance = this.newComponent(application, instantiateDefinition, constructorArgs);
            dependencyGraph.makeEarlyCreated(instantiateDefinition);
            newCreateInstance.push(instance);
            // updateStage(targetDefinition.cls, InstantiateStage.UNINITIALIZED);
            if (instantiateDefinition.isSingleton) {
                newSingletonInstances.set(instantiateDefinition.cls, instance);
            }
            targetClsInstanceMap.set(targetDefinition.cls, instance);

            // 3. 递归实例化field注入
            const componentClasses: Class<any>[] = [instantiateDefinition.cls];
            let parentCls = Object.getPrototypeOf(instantiateDefinition.cls);
            while (application.iocComponentDefinition.existDefinition(parentCls)) {
                componentClasses.unshift(parentCls);
                parentCls = Object.getPrototypeOf(parentCls);
            }
            const autowiredFields = new Map<Field, InheritedAutowiredField>();
            for (const declaringClass of componentClasses) {
                const fields = application.metadataRepository.listFieldByMetadataCls(declaringClass, Autowired);
                for (const field of fields) {
                    const autowired = application.metadataRepository.listFieldKindMetadata(
                        declaringClass,
                        field,
                        Autowired
                    )[0] as Autowired;
                    const qualifier = application.metadataRepository.listFieldKindMetadata(
                        declaringClass,
                        field,
                        Qualifier
                    )[0] as Qualifier | undefined;
                    // 子类同名字段覆盖父类，并按子类字段的位置注入。
                    autowiredFields.delete(field);
                    autowiredFields.set(field, { declaringClass, field, autowired, qualifier });
                }
            }
            for (const { field, autowired, qualifier } of autowiredFields.values()) {
                const autowiredCls = autowired.value;
                if (autowiredCls === undefined) {
                    instance[field] = undefined;
                    continue;
                }
                if (autowiredCls === instantiateDefinition.cls) {
                    // 检查自依赖：不能注入自己
                    // TODO: 如果autowiredCls是instantiateDefinition.cls的祖先类或者子孙类怎么办？
                    const diagnose = createDiagnose(DiagnoseCode.CO10012, instantiateDefinition.cls.name, field);
                    printDiagnose(diagnose);
                    instance[field] = undefined;
                    continue;
                }
                const realAutowiredDef = application.iocComponentDefinition.resolve(autowiredCls, qualifier?.value);
                if (realAutowiredDef.cls !== autowiredCls && realAutowiredDef.cls === instantiateDefinition.cls) {
                    // 自身更好是注入类的唯一子类
                    const diagnose = createDiagnose(DiagnoseCode.CO10012, instantiateDefinition.cls.name, field);
                    printDiagnose(diagnose);
                    instance[field] = undefined;
                    continue;
                }
                instance[field] = instantiateComponent(
                    {
                        classOrId: autowiredCls,
                        qualifier: qualifier?.value,
                    },
                    InjectType.autowired
                );
            }

            // 4. autowired也注入完毕
            if (typeof instance['init'] === 'function') {
                instance['init']?.call(instance, application);
            }
            dependencyGraph.removeDependency(targetDefinition, instantiateDefinition);
            // updateStage(targetDefinition.cls, InstantiateStage.INITIALIZED);

            return instance;
        };

        // TODO: 如果初始化多个，有没有先后顺序问题？
        const instance = instantiateComponent(userOption);
        // merge newSingletonInstances to singletonInstances
        if (newSingletonInstances.size > 0) {
            for (const [cls, instance] of newSingletonInstances.entries()) {
                this.singletonInstances.set(cls, instance);
                // 现在默认子类的singleton和父类都是保持一致的。TODO: 如果子类的singleton不是单例了，应该如何处理
            }
        }
        // 执行start方法
        for (const ins of newCreateInstance) {
            if (typeof ins['start'] === 'function') {
                ins['start']?.call(ins, application);
            }
        }
        return instance;
    }

    getViewComponent(application: Application, viewClass: Class<any>, props: any[]) {
        const targetDefinition = application.iocComponentDefinition.getDefinition(viewClass);
        if (!targetDefinition) {
            const diagnose = createDiagnose(
                DiagnoseCode.CO10011,
                typeof viewClass === 'string' ? viewClass : viewClass.name
            );
            throw new Error(stringifyDiagnose(diagnose));
        }
        // 视图组件目前简单的认为全是prototype，且不支持实例化子组件，TODO：补充不支持继承的限制和测试用例
        const instance = this.newComponent(application, targetDefinition, [props]);
        const autowiredFields = application.metadataRepository.listFieldByMetadataCls(targetDefinition.cls, Autowired);
        for (const field of autowiredFields) {
            const autowiredMetadatas = application.metadataRepository.listFieldKindMetadata(
                targetDefinition.cls,
                field,
                Autowired
            ) as Autowired[];
            if (autowiredMetadatas.length > 0) {
                const autowiredCls = autowiredMetadatas[0].value;
                if (autowiredCls === undefined) {
                    instance[field] = undefined;
                } else if (autowiredCls === targetDefinition.cls) {
                    // 检查自依赖：不能注入自己
                    // TODO: 如果autowiredCls是instantiateDefinition.cls的祖先类或者子孙类怎么办？
                    const diagnose = createDiagnose(DiagnoseCode.CO10012, targetDefinition.cls.name, field);
                    printDiagnose(diagnose);
                    instance[field] = undefined;
                } else {
                    const qualifierMetadatas = application.metadataRepository.listFieldKindMetadata(
                        targetDefinition.cls,
                        field,
                        Qualifier
                    ) as Qualifier[];
                    let qualifier: string;
                    if (qualifierMetadatas.length > 0) {
                        qualifier = qualifierMetadatas[0].value;
                    }
                    const autowiredInstance = this.getComponents(application, {
                        classOrId: autowiredCls,
                        qualifier,
                    });
                    instance[field] = autowiredInstance;
                }
            }
        }
        return instance;
    }

    destructor() {
        // TODO: 调用组件的destroy方法
        this.singletonInstances.clear();
    }
}

export default IocComponentFactory;
