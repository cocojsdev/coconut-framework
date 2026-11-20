import {
    createDecoratorExp,
    KindClass,
    KindField,
    KindMethod,
    KindGetter,
    DecoratorExpWithBind,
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
const target: DecoratorExpWithBind<Type[]> = createDecoratorExp<Type[]>();

export default target;
