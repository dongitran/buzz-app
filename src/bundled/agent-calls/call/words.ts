/** What a call says to the person, above all when something goes wrong. */

/** A time of the person's own clock, with the day when it is not today. */
export function clockTime(at: number, now = Date.now()): string {
  const date = new Date(at * 1000);
  const time = date.toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (date.toDateString() === new Date(now).toDateString()) return time;
  const day = date.toLocaleDateString([], { weekday: "long" });
  return `${day} ${time}`;
}

/** What the person may still talk today. */
export function minutesWords(minutes: number): string {
  if (minutes <= 0) return "Your time for calls today is used up.";
  const unit = minutes === 1 ? "minute" : "minutes";
  return `${minutes} ${unit} of calls left today.`;
}

/** Said before somebody leaves a call by starting another. */
export function elsewhereWords(
  agent: string,
  channel: string | undefined,
): string {
  const where = channel ? `#${channel}` : "another channel";
  return `You’re in a call with ${agent} in ${where}. Calling someone else leaves it.`;
}

/** The codes with which the service refuses a ticket, and `offline`. */
export function refusalWords(code: string, agent: string): string {
  const words: Record<string, string> = {
    offline: "There is no connection. Check your network, then try again.",
    not_allowed: `You're not allowed to call ${agent} here.`,
    notice_needed:
      "You have to agree to the notice first. Reload the page, then try again.",
    no_agent_here: `${agent} can't be called in this channel.`,
    full: "The call is full.",
    too_many_requests: "Too many tries. Wait a moment, then try again.",
    no_minutes_left: "The time for calls today is used up. Try again tomorrow.",
    bad_signature:
      "Your request couldn't be checked. Check your device's clock, then try again.",
    bad_request:
      "The call couldn't be set up. Reload the page, then try again.",
    too_large: "The call couldn't be set up. Reload the page, then try again.",
    not_ready: `${agent} isn't ready to talk. Try again in a moment.`,
  };
  return words[code] ?? `${agent} isn't ready to talk. Try again in a moment.`;
}

/** Why the browser gave no microphone, and what to do about it. */
export function microphoneWords(reason: string): string {
  // The part of the app that holds calls is loaded first; that failed.
  if (reason === "TypeError")
    return "The call couldn't be loaded. Check your network, reload the page, then try again.";
  if (reason === "NotAllowedError" || reason === "SecurityError")
    return "Your browser blocks the microphone. Allow it for this site in the address bar or the browser's settings, then press Call again.";
  if (reason === "NotFoundError" || reason === "OverconstrainedError")
    return "No microphone was found. Connect one, then press Call again.";
  if (reason === "NotReadableError" || reason === "AbortError")
    return "Your microphone is in use or not responding. Close other programs that use it, then press Call again.";
  return "Your microphone couldn't be started. Check it, then press Call again.";
}

/** Why the call ends when the agent says so. */
export function endingReason(why: string): string {
  if (why === "day") return "The time for calls today is used up.";
  if (why === "quiet")
    return "The call ended because nobody asked anything for a while.";
  if (why === "stopped")
    return "The call was stopped. You can call again in a moment.";
  if (why === "trouble")
    return "The call ended because something stopped working.";
  return "The call has ended.";
}

/** How long is left, while the call still goes on. */
export function endingNotice(seconds: number, why: string): string {
  const minutes = Math.round(seconds / 60);
  const left =
    seconds <= 0
      ? "now"
      : seconds < 60
        ? `in ${seconds} seconds`
        : `in ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  const because =
    why === "day"
      ? " The time for calls today is almost used up."
      : why === "quiet"
        ? " Nobody has asked anything for a while."
        : "";
  return `The call ends ${left}.${because}`;
}

/** Which part does not work, and until when if that is known. */
export function troubleWords(
  part: string,
  agent: string,
  until?: number,
): string {
  const words: Record<string, string> = {
    hearing: `${agent} can't hear anyone right now.`,
    voice: `${agent} can't speak right now. Answers appear as captions.`,
    mind: `${agent} can't answer right now.`,
    record: `${agent} can't write in the channel right now.`,
  };
  const said = words[part] ?? "Part of the call doesn't work right now.";
  return until ? `${said} Expected back at ${clockTime(until)}.` : said;
}

/** This page's own words for what the agent does, where the service says of
 * which kind it is. */
export function activityWords(
  kind: string | undefined,
  agent: string,
): string | undefined {
  const words: Record<string, string> = {
    searching: "is searching",
    reading: "is reading",
    drawing: "is drawing",
    chat: "is reading the chat",
    sending: "is sending",
  };
  const doing = kind && Object.hasOwn(words, kind) ? words[kind] : undefined;
  return doing && `${agent} ${doing}`;
}
