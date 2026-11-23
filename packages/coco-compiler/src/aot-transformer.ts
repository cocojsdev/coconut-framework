/**
 * AOT 装饰器转换。
 *
 * 删除装饰器节点，生成 registerComponent 注册代码（userDecoratorParams）。
 * 装饰器信息按 AST 结构机械翻译为 UserDecoratorParams，不查装饰器名表、不区分内置和自定义装饰器。
 */
import * as ts from 'typescript';
import {
    createIsPlaceholderExpression,
    createMetadataClassExpression,
    createNamedImport,
    createParamsObjectLiteral,
    extractIdentifierFromType,
    extractIdentifiersFromConstructor,
    findImportBindingName,
    getDecoratorInfo,
    getMemberDecorators,
    getMemberName,
    removeDecorators,
    updateTypeImports,
} from './util.ts';
import type { DecoratorInfo } from './util.ts';
import { ifNeedAdd$$idProperty } from './static-$$id-property.ts';

const KindClass = 'class';
const KindField = 'field';
const KindMethod = 'method';
const KindGetter = 'getter';

/**
 * 装饰器表达式的第一个参数，原样复制。
 * 无参数时沿用现有逻辑：@autowired() 取字段类型，@component() 取方法返回类型。
 */
function getDecoratorParam(
    decoratorInfo: DecoratorInfo,
    member: ts.ClassElement | ts.ClassDeclaration,
    markTypeIdentifier: (identifier: ts.Identifier) => void
): ts.Expression | undefined {
    const { name, call } = decoratorInfo;
    if (!call || call.arguments.length === 0) {
        if (name === 'autowired' && ts.isPropertyDeclaration(member) && member.type) {
            const identifier = extractIdentifierFromType(member.type);
            if (identifier) {
                markTypeIdentifier(identifier);
                return identifier;
            }
        }
        if (name === 'component' && ts.isMethodDeclaration(member) && member.type) {
            const identifier = extractIdentifierFromType(member.type);
            if (identifier) {
                markTypeIdentifier(identifier);
                return identifier;
            }
        }
        return undefined;
    }
    return call.arguments[0];
}

interface AotTransformerOption {
    idPrefix: string;
    addConstructorInjectImportStmt?: 'coco-ioc-container' | '@cocojs/mvc';
}

function createAotTransformerFactory(option: AotTransformerOption): ts.TransformerFactory<ts.SourceFile> {
    const { idPrefix, addConstructorInjectImportStmt } = option;
    const registerComponentModule = addConstructorInjectImportStmt ?? '@cocojs/mvc';
    return (context) => {
        return (sourceFile) => {
            const typeIdentifiers: ts.Identifier[] = [];
            let needConstructorInjectImport = false;
            let needRegisterComponentImport = false;
            let needBindPlaceholderImport = false;
            const existedConstructorInjectName = findImportBindingName(sourceFile, 'constructorInject');
            const constructorInjectName = existedConstructorInjectName ?? 'constructorInject';
            const existedRegisterComponentName = findImportBindingName(sourceFile, 'registerComponent');
            const registerComponentName = existedRegisterComponentName ?? 'registerComponent';
            const existedBindPlaceholderName = findImportBindingName(sourceFile, 'bindPlaceholderMetadataClass');
            const bindPlaceholderName = existedBindPlaceholderName ?? 'bindPlaceholderMetadataClass';

            const visit: ts.Visitor = (node) => {
                if (ts.isClassExpression(node)) {
                    const decorators = (node.modifiers ?? []).filter(ts.isDecorator);
                    if (decorators.length) {
                        throw new Error('AOT 编译暂不支持类表达式上的装饰器，请使用类声明。');
                    }
                    return ts.visitEachChild(node, visit, context);
                }
                if (ts.isSourceFile(node)) {
                    return ts.factory.updateSourceFile(node, visitStatements(node.statements, true));
                }
                if (ts.isBlock(node)) {
                    return ts.factory.updateBlock(node, visitStatements(node.statements, false));
                }
                if (ts.isModuleBlock(node)) {
                    return ts.factory.updateModuleBlock(node, visitStatements(node.statements, false));
                }
                if (ts.isCaseClause(node)) {
                    return ts.factory.updateCaseClause(node, node.expression, visitStatements(node.statements, false));
                }
                if (ts.isDefaultClause(node)) {
                    return ts.factory.updateDefaultClause(node, visitStatements(node.statements, false));
                }
                return ts.visitEachChild(node, visit, context);
            };

            function visitStatements(statements: readonly ts.Statement[], topLevel: boolean): ts.Statement[] {
                const result: ts.Statement[] = [];
                const registrations: ts.Statement[] = [];
                const bindCalls: ts.Statement[] = [];
                // 非顶层作用域内，注册代码统一放在最后一个被装饰类之后，
                // 保证同一作用域内的前向引用（后面的类）在注册时已经完成声明。
                let insertAfterIndex = -1;
                for (const statement of statements) {
                    if (ts.isClassDeclaration(statement)) {
                        const { updatedClass, registration, bindCalls: classBindCalls } = processClass(statement);
                        result.push(ts.visitEachChild(updatedClass, visit, context));
                        bindCalls.push(...classBindCalls);
                        if (registration) {
                            registrations.push(registration);
                            insertAfterIndex = result.length - 1;
                        }
                    } else {
                        result.push(ts.visitNode(statement, visit) as ts.Statement);
                    }
                }
                if (topLevel) {
                    return [...result, ...bindCalls, ...registrations];
                }
                if (insertAfterIndex >= 0) {
                    result.splice(insertAfterIndex + 1, 0, ...bindCalls, ...registrations);
                }
                return result;
            }

            function processClass(classDeclaration: ts.ClassDeclaration): {
                updatedClass: ts.ClassDeclaration;
                registration?: ts.Statement;
                bindCalls: ts.Statement[];
            } {
                const classDecorators = (classDeclaration.modifiers ?? []).filter(ts.isDecorator) as ts.Decorator[];
                const className = classDeclaration.name?.text;
                if (classDecorators.length && !className) {
                    throw new Error('AOT 编译要求被装饰的类必须有类名。');
                }

                const params: ts.ObjectLiteralExpression[] = [];
                const markTypeIdentifier = (identifier: ts.Identifier) => {
                    typeIdentifiers.push(identifier);
                };
                const bindCalls: ts.Statement[] = [];

                const classParams: ts.ObjectLiteralExpression[] = [];
                for (const decorator of classDecorators) {
                    const decoratorInfo = getDecoratorInfo(decorator);
                    if (decoratorInfo.isDecorateSelf) {
                        // decorateSelf 的 metadataClass 是被装饰类自身
                        classParams.push(
                            createParamsObjectLiteral(
                                KindClass,
                                ts.factory.createIdentifier(className),
                                ts.factory.createFalse(),
                                getDecoratorParam(decoratorInfo, classDeclaration, markTypeIdentifier)
                            )
                        );
                        // 生成 bindPlaceholderMetadataClass(d, M) 调用
                        bindCalls.push(
                            ts.factory.createExpressionStatement(
                                ts.factory.createCallExpression(
                                    ts.factory.createIdentifier(bindPlaceholderName),
                                    undefined,
                                    [
                                        ts.factory.createIdentifier(decoratorInfo.name),
                                        ts.factory.createIdentifier(className),
                                    ]
                                )
                            )
                        );
                        needBindPlaceholderImport = !existedBindPlaceholderName;
                    } else {
                        classParams.push(
                            createParamsObjectLiteral(
                                KindClass,
                                createMetadataClassExpression(decoratorInfo.name),
                                createIsPlaceholderExpression(decoratorInfo.name),
                                getDecoratorParam(decoratorInfo, classDeclaration, markTypeIdentifier)
                            )
                        );
                    }
                }
                // 运行时装饰器按从下往上的顺序应用，注册顺序保持一致
                classParams.reverse();

                // 构造函数注入：类上有装饰器且没有显式 @constructorInject 时，自动补全构造函数参数类型
                const hasExplicitConstructorInject = classDecorators.some(
                    (decorator) => getDecoratorInfo(decorator).name === 'constructorInject'
                );
                if (classDecorators.length && !hasExplicitConstructorInject) {
                    const ctor = classDeclaration.members.find((member): member is ts.ConstructorDeclaration =>
                        ts.isConstructorDeclaration(member)
                    );
                    const identifiers = ctor ? extractIdentifiersFromConstructor(ctor) : [];
                    if (identifiers.length) {
                        identifiers.forEach(markTypeIdentifier);
                        // jit 中自动追加的@constructorInject位于修饰符末尾，会最先被应用
                        classParams.unshift(
                            createParamsObjectLiteral(
                                KindClass,
                                createMetadataClassExpression(constructorInjectName),
                                createIsPlaceholderExpression(constructorInjectName),
                                ts.factory.createArrayLiteralExpression(identifiers, false)
                            )
                        );
                        if (!existedConstructorInjectName) {
                            needConstructorInjectImport = true;
                        }
                    }
                }
                params.push(...classParams);

                const members = classDeclaration.members.map((member) => {
                    const decorators = getMemberDecorators(member);
                    if (!decorators.length) {
                        return member;
                    }
                    let metadataKind: string;
                    if (ts.isPropertyDeclaration(member)) {
                        metadataKind = KindField;
                    } else if (ts.isMethodDeclaration(member)) {
                        metadataKind = KindMethod;
                    } else if (ts.isGetAccessorDeclaration(member)) {
                        metadataKind = KindGetter;
                    } else {
                        throw new Error(`AOT 编译暂不支持 setter 上的装饰器：${className}.${getMemberName(member)}`);
                    }
                    const field = getMemberName(member);
                    // 运行时装饰器按从下往上的顺序应用，注册顺序保持一致
                    for (const decorator of [...decorators].reverse()) {
                        const decoratorInfo = getDecoratorInfo(decorator);
                        if (decoratorInfo.isDecorateSelf) {
                            throw new Error('AOT 编译暂不支持在成员上使用 decorateSelf。');
                        }
                        params.push(
                            createParamsObjectLiteral(
                                metadataKind,
                                createMetadataClassExpression(decoratorInfo.name),
                                createIsPlaceholderExpression(decoratorInfo.name),
                                getDecoratorParam(decoratorInfo, member, markTypeIdentifier),
                                field
                            )
                        );
                    }
                    return removeDecorators(member);
                });

                const newMembers: ts.ClassElement[] = [];
                if (params.length && !className) {
                    throw new Error('AOT 编译要求被装饰的类必须有类名。');
                }
                // 被装饰的类（含只有字段/方法装饰器的普通基类）都需要$$id
                if (params.length) {
                    const $$idProperty = ifNeedAdd$$idProperty(classDeclaration, idPrefix);
                    if ($$idProperty) {
                        newMembers.push($$idProperty);
                    }
                }
                newMembers.push(...members);

                const modifiers = classDeclaration.modifiers?.filter((modifier) => !ts.isDecorator(modifier));
                const updatedClass = ts.factory.updateClassDeclaration(
                    classDeclaration,
                    modifiers && modifiers.length ? modifiers : undefined,
                    classDeclaration.name,
                    classDeclaration.typeParameters,
                    classDeclaration.heritageClauses,
                    newMembers
                );

                if (!params.length) {
                    return { updatedClass, bindCalls };
                }

                needRegisterComponentImport = !existedRegisterComponentName;
                const registration = ts.factory.createExpressionStatement(
                    ts.factory.createCallExpression(ts.factory.createIdentifier(registerComponentName), undefined, [
                        ts.factory.createIdentifier(className as string),
                        ts.factory.createArrayLiteralExpression(params, true),
                    ])
                );
                return { updatedClass, registration, bindCalls };
            }

            const statements = visitStatements(sourceFile.statements, true);
            let updatedSourceFile = ts.factory.updateSourceFile(sourceFile, statements);

            // 补全 import：注入目标类型和自动生成的 constructorInject
            const importConstructorInject = needConstructorInjectImport
                ? { module: addConstructorInjectImportStmt ?? '@cocojs/mvc' }
                : undefined;
            updatedSourceFile = updateTypeImports(updatedSourceFile, typeIdentifiers, importConstructorInject);

            // 补全 import：registerComponent 和 bindPlaceholderMetadataClass
            const extraImports: ts.ImportDeclaration[] = [];
            if (needRegisterComponentImport) {
                extraImports.push(
                    createNamedImport(registerComponentName, 'registerComponent', registerComponentModule)
                );
            }
            if (needBindPlaceholderImport) {
                extraImports.push(
                    createNamedImport(bindPlaceholderName, 'bindPlaceholderMetadataClass', registerComponentModule)
                );
            }
            if (extraImports.length) {
                updatedSourceFile = ts.factory.updateSourceFile(updatedSourceFile, [
                    ...extraImports,
                    ...updatedSourceFile.statements,
                ]);
            }

            return updatedSourceFile;
        };
    };
}

export { createAotTransformerFactory };
