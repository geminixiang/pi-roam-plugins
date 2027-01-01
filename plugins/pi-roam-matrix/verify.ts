import { connect } from "./settings.ts";
const session = process.argv[2];
if (!session) throw Error("Pass the session ID");
const { configured, joined } = await (await connect(session)).verify();
console.log(`Matrix account verified. Joined ${joined}/${configured} configured rooms.`);
if (configured !== joined) process.exitCode = 1;
