export class SerializedWriter<T> {
  private tail = Promise.resolve();

  constructor(private readonly write: (value: T) => Promise<void>) {}

  enqueue(value: T): Promise<void> {
    const pending = this.tail.then(() => this.write(value));
    this.tail = pending.catch(() => undefined);
    return pending;
  }
}
