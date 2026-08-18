export class RequestClock {
  private value = 0;

  next(): number {
    this.value += 1;
    return this.value;
  }

  current(): number {
    return this.value;
  }

  isCurrent(requestId: number): boolean {
    return requestId === this.value;
  }
}
