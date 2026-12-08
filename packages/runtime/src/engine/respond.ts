/**
 * Serializes all responses to one Discord interaction and tracks its state so reply blocks
 * do the right thing after an (auto-)defer:
 *   none     → reply() / update() / showModal() / defer
 *   deferred → (kind 'reply') first reply edits the "thinking…" placeholder, later ones follow up
 *              (kind 'update') replies follow up, update() edits the original message
 *   replied  → replies follow up, update() edits the component's message
 * Works with real discord.js interactions and with test fakes exposing the same methods.
 */

export const EPHEMERAL = 1 << 6;

export type DeferMode = 'reply' | 'update';

export interface AutoDeferOptions {
  mode: DeferMode;
  ephemeral: boolean;
  /** ms before deferring (default 2200). */
  afterMs?: number;
}

/* eslint-disable @typescript-eslint/no-explicit-any */
export class InteractionResponder {
  state: 'none' | 'deferred' | 'replied' = 'none';
  deferKind: DeferMode | null = null;
  /** True once the placeholder of a deferred reply has been replaced. */
  private placeholderUsed = false;
  /** Whether the "thinking…" placeholder is ephemeral. */
  private deferEphemeral = false;
  private chain: Promise<unknown> = Promise.resolve();
  private timer: NodeJS.Timeout | null = null;
  /** The first reply message (for edit/delete of the original reply). */
  replyMessage: any = null;

  constructor(readonly ix: any) {
    if (ix?.deferred) {
      this.state = 'deferred';
      this.deferKind = 'reply';
    } else if (ix?.replied) this.state = 'replied';
  }

  get acknowledged(): boolean {
    return this.state !== 'none';
  }

  get isComponent(): boolean {
    return typeof this.ix?.update === 'function' && typeof this.ix?.deferUpdate === 'function' && !!this.ix?.message;
  }

  private serial<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.chain.then(fn, fn);
    this.chain = p.catch(() => undefined);
    return p;
  }

  startAutoDefer(opts: AutoDeferOptions): void {
    this.cancelAutoDefer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.serial(async () => {
        if (this.state !== 'none') return;
        await this.deferNow(opts.mode, opts.ephemeral);
      }).catch(() => undefined);
    }, opts.afterMs ?? 2200);
    this.timer.unref?.();
  }

  cancelAutoDefer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private async deferNow(mode: DeferMode, ephemeral: boolean) {
    if (mode === 'update' && typeof this.ix.deferUpdate === 'function' && this.ix.message) {
      await this.ix.deferUpdate();
      this.deferKind = 'update';
    } else {
      await this.ix.deferReply(ephemeral ? { flags: EPHEMERAL } : {});
      this.deferKind = 'reply';
      this.deferEphemeral = ephemeral;
    }
    this.state = 'deferred';
  }

  defer(mode: DeferMode, ephemeral: boolean): Promise<void> {
    return this.serial(async () => {
      this.cancelAutoDefer();
      if (this.state !== 'none') return;
      await this.deferNow(mode, ephemeral);
    });
  }

  /** Send a reply (or the appropriate follow-up). Returns the message when available. */
  reply(payload: Record<string, any>, ephemeral = false): Promise<any> {
    return this.serial(async () => {
      this.cancelAutoDefer();
      const flags = (payload.flags ?? 0) | (ephemeral ? EPHEMERAL : 0);
      const body = { ...payload, flags };
      if (this.state === 'none') {
        const res = await this.ix.reply({ ...body, withResponse: true });
        this.state = 'replied';
        this.replyMessage = res?.resource?.message ?? (await this.fetchReply());
        return this.replyMessage;
      }
      if (this.state === 'deferred' && this.deferKind === 'reply' && !this.placeholderUsed && ephemeral && !this.deferEphemeral) {
        // a public placeholder cannot become ephemeral: remove it and send the reply privately
        this.placeholderUsed = true;
        await this.ix.deleteReply().catch(() => undefined);
        const msg = await this.ix.followUp(body);
        this.state = 'replied';
        this.replyMessage = msg ?? null;
        return msg;
      }
      if (this.state === 'deferred' && this.deferKind === 'reply' && !this.placeholderUsed) {
        this.placeholderUsed = true;
        const { flags: _f, ...edit } = body;
        void _f;
        const msg = await this.ix.editReply(edit);
        this.state = 'replied';
        this.replyMessage = msg ?? null;
        return msg;
      }
      const msg = await this.ix.followUp(body);
      this.state = 'replied';
      if (!this.replyMessage) this.replyMessage = msg ?? null;
      return msg;
    });
  }

  followUp(payload: Record<string, any>, ephemeral = false): Promise<any> {
    return this.serial(async () => {
      this.cancelAutoDefer();
      if (this.state === 'none') {
        // nothing to follow up yet → this becomes the reply
        const res = await this.ix.reply({ ...payload, flags: (payload.flags ?? 0) | (ephemeral ? EPHEMERAL : 0), withResponse: true });
        this.state = 'replied';
        this.replyMessage = res?.resource?.message ?? (await this.fetchReply());
        return this.replyMessage;
      }
      return this.ix.followUp({ ...payload, flags: (payload.flags ?? 0) | (ephemeral ? EPHEMERAL : 0) });
    });
  }

  /** Update the message a component belongs to. */
  update(payload: Record<string, any>): Promise<any> {
    return this.serial(async () => {
      this.cancelAutoDefer();
      if (!this.ix?.message) throw new Error('"Update Clicked Message" only works for button/select interactions.');
      if (this.state === 'none' && typeof this.ix.update === 'function') {
        await this.ix.update(payload);
        this.state = 'replied';
        this.deferKind = 'update';
        return this.ix.message;
      }
      if (this.state === 'deferred' && this.deferKind === 'update') {
        const msg = await this.ix.editReply(payload);
        this.state = 'replied';
        return msg;
      }
      return this.ix.message.edit(payload);
    });
  }

  editReply(payload: Record<string, any>): Promise<any> {
    return this.serial(async () => {
      this.cancelAutoDefer();
      if (this.state === 'none') throw new Error('There is no reply to edit yet.');
      if (this.deferKind === 'reply') this.placeholderUsed = true;
      return this.ix.editReply(payload);
    });
  }

  deleteReply(): Promise<void> {
    return this.serial(async () => {
      this.cancelAutoDefer();
      if (this.state === 'none') throw new Error('There is no reply to delete.');
      await this.ix.deleteReply();
    });
  }

  showModal(modal: any): Promise<void> {
    return this.serial(async () => {
      this.cancelAutoDefer();
      if (this.state !== 'none') throw new Error('A modal must be the first response to an interaction (it was already replied to or deferred).');
      if (typeof this.ix.showModal !== 'function') throw new Error('This interaction cannot open a modal.');
      await this.ix.showModal(modal);
      this.state = 'replied';
    });
  }

  /**
   * Called when the run ends: acknowledge silently where possible so Discord does not show
   * "This interaction failed", and remove a dangling "thinking…" placeholder.
   * Returns a warning message when the interaction was never answered.
   */
  finalize(): Promise<string | null> {
    return this.serial(async () => {
      this.cancelAutoDefer();
      if (this.state === 'none') {
        if (this.isComponent) {
          await this.ix.deferUpdate().catch(() => undefined);
          this.state = 'deferred';
          return null;
        }
        return 'The flow finished without replying to the interaction (Discord shows "The application did not respond"). Add a Send Message block.';
      }
      if (this.state === 'deferred' && this.deferKind === 'reply' && !this.placeholderUsed) {
        await this.ix.deleteReply().catch(() => undefined);
      }
      return null;
    });
  }

  private async fetchReply(): Promise<any> {
    try {
      return typeof this.ix.fetchReply === 'function' ? await this.ix.fetchReply() : null;
    } catch {
      return null;
    }
  }
}
