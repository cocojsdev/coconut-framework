import { Metadata, component, Component, SCOPE, scope, target, Target } from 'coco-ioc-container';
import { ReactNoopUpdateQueue } from 'react';

/**
 * @public
 */
@target([Target.Type.Class])
@scope(SCOPE.Prototype)
@component()
class View extends Metadata {}

export default View;
