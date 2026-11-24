import {
    createDecoratorExp,
    KindClass,
    KindField,
    KindMethod,
    KindGetter,
    PlaceholderDecoratorExp,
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
const target: PlaceholderDecoratorExp<Type[]> = createDecoratorExp<Type[]>();

export default target;
