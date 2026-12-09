import 'reflect-metadata';
import { container, type DependencyContainer } from 'tsyringe';

export {
  container,
  inject,
  injectable,
  singleton,
  injectAll,
  type DependencyContainer,
} from 'tsyringe';

/** Fresh child container, e.g. one per test so registrations don't leak. */
export function createChildContainer(parent: DependencyContainer = container): DependencyContainer {
  return parent.createChildContainer();
}
