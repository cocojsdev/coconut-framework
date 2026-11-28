import { createDecoratorExp, type Decorator } from 'coco-ioc-container';
import { ReactNoopUpdateQueue } from 'react';
import View from './metadata/view';

export default createDecoratorExp(View, {
    // 当@view作为类装饰时，实例化后给组件实例挂载updater，用于触发调度器
    // TODO: View的复合装饰器也要支持的吧
    componentPostConstruct(this: any) {
        if (!this.updater) {
            this.updater = ReactNoopUpdateQueue;
        }
    },
}) as () => Decorator<ClassDecoratorContext>;
