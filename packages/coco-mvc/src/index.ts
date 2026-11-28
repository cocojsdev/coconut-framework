export {
    Metadata,
    Autowired,
    autowired,
    id,
    Id,
    Component,
    component,
    Scope,
    scope,
    SCOPE,
    Configuration,
    configuration,
    ConstructorInject,
    constructorInject,
    Target,
    target,
    type Type,
    metadataFor,
    Qualifier,
    qualifier,
    Value,
    value,
    createDecoratorExp,
    bindPlaceholderMetadataClass,
    registerComponent,
    getRegistry,
    type UserDecoratorParams,
    Application,
    PropertiesConfig,
    type Decorator,
    type PlaceholderDecoratorExp,
    type Field,
    KindClass,
    KindField,
    KindMethod,
} from 'coco-ioc-container';
export * from 'coco-view';
export * from 'coco-router';
export * from 'react';
export { Render, WebRender } from 'coco-render';
export { default as Api } from './decorator/metadata/api';
export { default as api } from './decorator/api';
export { default as Service } from './decorator/metadata/service';
export { default as service } from './decorator/service';
export { default as GlobalData } from './decorator/metadata/global-data';
export { default as globalData } from './decorator/global-data';
export { default as Util } from './decorator/metadata/util';
export { default as util } from './decorator/util';
export { default as WebApplication } from './decorator/metadata/web-application';
export { default as webApplication } from './decorator/web-application';
