const NAME = "pawl";

export function tellVerified(): void {
  try {
    const channel = new BroadcastChannel(NAME);
    channel.postMessage({ type: "verified" });
    channel.close();
  } catch {
    return;
  }
}

export function hearVerified(heard: () => void): () => void {
  try {
    const channel = new BroadcastChannel(NAME);
    channel.onmessage = (event: MessageEvent<{ type?: unknown }>) => {
      if (event.data?.type === "verified") heard();
    };
    return () => channel.close();
  } catch {
    return () => undefined;
  }
}
