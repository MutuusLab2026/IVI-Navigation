import { subscribeRcEvents } from "../server/rc-event-stream.mjs";

const link = subscribeRcEvents({
  url: process.env.IVI_RC_EVENTS_URL || "http://192.168.219.100:8080/ivi/events",
  onEvent: () => {},
});
await new Promise((resolve) => setTimeout(resolve, 3000));
console.log(JSON.stringify(link.status, null, 2));
process.exitCode = link.status.connected ? 0 : 1;
link.stop();
