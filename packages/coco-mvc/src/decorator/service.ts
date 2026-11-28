import { createDecoratorExp, type Decorator } from 'coco-ioc-container';
import Service from './metadata/service';

export default createDecoratorExp(Service) as () => Decorator<ClassDecoratorContext>;
