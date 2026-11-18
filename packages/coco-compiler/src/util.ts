import * as ts from 'typescript';

const wrapperClassName = ['String', 'Number', 'Boolean'];
const innerClassName = ['Object', 'Symbol', 'Array', 'Map', 'Set', 'Function'];

interface DecoratorInfo {
    name: string;
    call?: ts.CallExpression;
    isDecorateSelf?: boolean;
}

function getDecoratorInfo(decorator: ts.Decorator): DecoratorInfo {
    const expression = decorator.expression;
    if (ts.isCallExpression(expression)) {
        const callee = expression.expression;
        if (ts.isIdentifier(callee)) {
            return { name: callee.text, call: expression };
        }
        if (
            ts.isPropertyAccessExpression(callee) &&
            callee.name.text === 'decorateSelf' &&
            ts.isIdentifier(callee.expression)
        ) {
            return { name: callee.expression.text, call: expression, isDecorateSelf: true };
        }
    }
    if (ts.isIdentifier(expression)) {
        return { name: expression.text };
    }
    if (
        ts.isPropertyAccessExpression(expression) &&
        expression.name.text === 'decorateSelf' &&
        ts.isIdentifier(expression.expression)
    ) {
        return { name: expression.expression.text, isDecorateSelf: true };
    }
    throw new Error('AOT 编译暂不支持复杂的装饰器表达式，请使用标识符形式调用装饰器，例如 @component()。');
}

function getMemberDecorators(member: ts.ClassElement): ts.Decorator[] {
    if (
        !ts.isPropertyDeclaration(member) &&
        !ts.isMethodDeclaration(member) &&
        !ts.isGetAccessorDeclaration(member) &&
        !ts.isSetAccessorDeclaration(member)
    ) {
        return [];
    }
    return (member.modifiers ?? []).filter(ts.isDecorator) as ts.Decorator[];
}

function getMemberName(member: ts.ClassElement): string {
    const name = (member as ts.NamedDeclaration).name;
    if (name && (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name))) {
        return name.text;
    }
    throw new Error('AOT 编译暂不支持计算属性或私有字段上的装饰器。');
}

function removeDecorators(member: ts.ClassElement): ts.ClassElement {
    if (
        !ts.isPropertyDeclaration(member) &&
        !ts.isMethodDeclaration(member) &&
        !ts.isGetAccessorDeclaration(member) &&
        !ts.isSetAccessorDeclaration(member)
    ) {
        return member;
    }
    const modifiers = member.modifiers?.filter((modifier) => !ts.isDecorator(modifier));
    const normalizedModifiers = modifiers && modifiers.length ? modifiers : undefined;
    if (ts.isPropertyDeclaration(member)) {
        return ts.factory.updatePropertyDeclaration(
            member,
            normalizedModifiers,
            member.name,
            member.questionToken ?? member.exclamationToken,
            member.type,
            member.initializer
        );
    }
    if (ts.isMethodDeclaration(member)) {
        return ts.factory.updateMethodDeclaration(
            member,
            normalizedModifiers,
            member.asteriskToken,
            member.name,
            member.questionToken,
            member.typeParameters,
            member.parameters,
            member.type,
            member.body
        );
    }
    if (ts.isGetAccessorDeclaration(member)) {
        return ts.factory.updateGetAccessorDeclaration(
            member,
            normalizedModifiers,
            member.name,
            member.parameters,
            member.type,
            member.body
        );
    }
    return ts.factory.updateSetAccessorDeclaration(
        member as ts.SetAccessorDeclaration,
        normalizedModifiers,
        (member as ts.SetAccessorDeclaration).name,
        (member as ts.SetAccessorDeclaration).parameters,
        (member as ts.SetAccessorDeclaration).body
    );
}

function createMetadataClassExpression(identifierName: string): ts.Expression {
    return ts.factory.createPropertyAccessExpression(ts.factory.createIdentifier(identifierName), '$$metadataClass');
}

function createIsPlaceholderExpression(identifierName: string): ts.Expression {
    return ts.factory.createPropertyAccessExpression(
        ts.factory.createIdentifier(identifierName),
        '$$isPlaceholderDecoratorExp'
    );
}

function createParamsObjectLiteral(
    metadataKind: string,
    metadataClassExpr: ts.Expression,
    isPlaceholderExpr: ts.Expression,
    metadataParam: ts.Expression | undefined,
    field?: string
): ts.ObjectLiteralExpression {
    const properties: ts.ObjectLiteralElementLike[] = [
        ts.factory.createPropertyAssignment('metadataKind', ts.factory.createStringLiteral(metadataKind)),
        ts.factory.createPropertyAssignment('metadataClass', metadataClassExpr),
        ts.factory.createPropertyAssignment('metadataParam', metadataParam ?? ts.factory.createIdentifier('undefined')),
        ts.factory.createPropertyAssignment('isPlaceholderDecoratorExp', isPlaceholderExpr),
    ];
    if (field !== undefined) {
        properties.push(ts.factory.createPropertyAssignment('field', ts.factory.createStringLiteral(field)));
    }
    return ts.factory.createObjectLiteralExpression(properties, false);
}

function extractIdentifiersFromConstructor(ctor: ts.ConstructorDeclaration): ts.Identifier[] {
    const identifiers: ts.Identifier[] = [];
    for (const param of ctor.parameters) {
        if (!param.type) {
            return [];
        }
        const identifier = extractIdentifierFromType(param.type);
        if (!identifier) {
            return [];
        }
        identifiers.push(identifier);
    }
    return identifiers;
}

// {}
function isObjectType(type?: ts.TypeNode): boolean {
    return !!type && ts.isTypeLiteralNode(type);
}

// []
function isTupleArray(type?: ts.TypeNode): boolean {
    return !!type && ts.isTupleTypeNode(type);
}

// () => {}
function isFunctionType(type?: ts.TypeNode): boolean {
    return !!type && ts.isFunctionTypeNode(type);
}

function extractIdentifierFromType(type: ts.TypeNode): ts.Identifier | undefined {
    if (ts.isTypeReferenceNode(type)) {
        if (ts.isIdentifier(type.typeName)) {
            if (
                wrapperClassName.includes(type.typeName.text) ||
                innerClassName.includes(type.typeName.text)
            ) {
                return ts.factory.createIdentifier('undefined');
            }
            return ts.factory.createIdentifier(type.typeName.text);
        }
    } else if (
        type.kind === ts.SyntaxKind.StringKeyword ||
        type.kind === ts.SyntaxKind.NumberKeyword ||
        type.kind === ts.SyntaxKind.BooleanKeyword ||
        type.kind === ts.SyntaxKind.ObjectKeyword ||
        (type && ts.isLiteralTypeNode(type) && type.literal.kind === ts.SyntaxKind.NullKeyword) ||
        type.kind === ts.SyntaxKind.UndefinedKeyword ||
        type.kind === ts.SyntaxKind.SymbolKeyword
    ) {
        return ts.factory.createIdentifier('undefined');
    } else if (
        isObjectType(type) ||
        isTupleArray(type) ||
        isFunctionType(type)
    ) {
        return ts.factory.createIdentifier('undefined');
    }

    return undefined;
}

function findImportBindingName(sourceFile: ts.SourceFile, importedName: string): string | undefined {
    for (const statement of sourceFile.statements) {
        if (!ts.isImportDeclaration(statement)) {
            continue;
        }
        const clause = statement.importClause;
        if (!clause) {
            continue;
        }
        if (clause.name?.text === importedName) {
            return clause.name.text;
        }
        const namedBindings = clause.namedBindings;
        if (namedBindings && ts.isNamedImports(namedBindings)) {
            for (const element of namedBindings.elements) {
                const imported = (element.propertyName ?? element.name).text;
                if (imported === importedName) {
                    return element.name.text;
                }
            }
        }
        if (namedBindings && ts.isNamespaceImport(namedBindings) && namedBindings.name.text === importedName) {
            return namedBindings.name.text;
        }
    }
    return undefined;
}

function createNamedImport(localName: string, importedName: string, module: string): ts.ImportDeclaration {
    return ts.factory.createImportDeclaration(
        undefined, // modifiers
        ts.factory.createImportClause(
            false,
            undefined,
            ts.factory.createNamedImports([
                ts.factory.createImportSpecifier(
                    false,
                    localName === importedName ? undefined : ts.factory.createIdentifier(importedName),
                    ts.factory.createIdentifier(localName)
                ),
            ])
        ),
        ts.factory.createStringLiteral(module),
        undefined
    );
}

function createImport(className: string, importPath: string) {
    return ts.factory.createImportDeclaration(
        undefined,
        ts.factory.createImportClause(undefined, ts.factory.createIdentifier(className), undefined),
        ts.factory.createStringLiteral(importPath),
        undefined
    );
}

function updateTypeImports(
    sourceFile: ts.SourceFile,
    identifyList: ts.Identifier[] = [],
    importConstructorInjectDecorator?: { module: string }
): ts.SourceFile {
    if (!identifyList.length) {
        return sourceFile;
    }
    const importNames = new Set<string>();
    identifyList.forEach((iden) => importNames.add(iden.text));
    const newStatements = [];
    for (const name of importNames) {
        for (const stmt of sourceFile.statements) {
            if (ts.isImportDeclaration(stmt)) {
                if (stmt.importClause.namedBindings?.kind === ts.SyntaxKind.NamedImports) {
                    const match = stmt.importClause.namedBindings.elements.find((e) => name === e.name.text);
                    if (match) {
                        const importPath = (<ts.StringLiteral>stmt.moduleSpecifier).text;
                        newStatements.push(createNamedImport(name, name, importPath));
                        break;
                    }
                }
                if (stmt.importClause.name && ts.isIdentifier(stmt.importClause.name)) {
                    if (stmt.importClause.name.text === name) {
                        const importPath = (<ts.StringLiteral>stmt.moduleSpecifier).text;
                        newStatements.push(createImport(name, importPath));
                        break;
                    }
                }
            }
        }
    }
    if (importConstructorInjectDecorator) {
        newStatements.push(
            ts.factory.createImportDeclaration(
                undefined,
                ts.factory.createImportClause(
                    undefined,
                    undefined,
                    ts.factory.createNamedImports([
                        ts.factory.createImportSpecifier(
                            false,
                            undefined,
                            ts.factory.createIdentifier('constructorInject')
                        ),
                    ])
                ),
                ts.factory.createStringLiteral(importConstructorInjectDecorator.module),
                undefined
            )
        );
    }
    return ts.factory.updateSourceFile(sourceFile, [...newStatements, ...sourceFile.statements]);
}
export type { DecoratorInfo };
export {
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
};
