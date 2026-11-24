import Metadata from '../../metadata/instantiate-one-metadata';
import metadataFor from '../metadata-for';
import target, { Type } from '../target';

/**
 * @public
 */
@metadataFor(target)
@target([Type.Class])
class Target extends Metadata {
    static Type = Type;

    value: Type[];
}

export default Target;
