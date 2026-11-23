import {
    createDecoratorExp,
    KindClass,
    KindField,
    KindMethod,
    KindGetter,
    DecoratorExpWithDecoratorSelf,
} from '../create-decorator-exp';

/**
 * @public
 */
export enum Type {
    Class = KindClass,
    Field = KindField,
    Method = KindMethod,
    Getter = KindGetter,
}

/**
 * @public
 */
const target: DecoratorExpWithDecoratorSelf<Type[]> = createDecoratorExp<Type[]>();

export default target;
