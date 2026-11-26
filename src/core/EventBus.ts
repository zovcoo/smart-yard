type Handler<T> = (payload: T) => void;

/** 简单的类型化事件总线 */
export class EventBus<Events extends Record<string, unknown>> {
  private handlers: { [K in keyof Events]?: Handler<Events[K]>[] } = {};

  on<K extends keyof Events>(name: K, fn: Handler<Events[K]>): void {
    (this.handlers[name] ??= []).push(fn);
  }

  emit<K extends keyof Events>(name: K, payload: Events[K]): void {
    for (const fn of this.handlers[name] ?? []) fn(payload);
  }
}
