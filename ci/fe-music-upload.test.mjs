import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { uploadMusicFile, ensureTrack, MUSIC_SOCKET, MUSIC_MSG } from "../scripts/fe-music-shared.js";

test("direct and GM-proxied music uploads only add a track after a confirmed file write", async t => {
  const read = name => readFileSync(new URL("../scripts/" + name, import.meta.url), "utf8");
  const direct = read("fe-music-app.js").match(/^ {2}async _directUpload\([^\n]*\n[\s\S]*?^ {2}\}/m)[0];
  const proxy = read("fe-music.js").match(/^async function gmHandleUploadFinish\([^\n]*\n[\s\S]*?^\}/m)[0];
  let result;
  const old = globalThis.CONFIG;
  globalThis.CONFIG = { ux: { FilePicker: { upload: async () => result } } };
  t.after(() => { globalThis.CONFIG = old; });
  const paths = [];
  const playlist = { id: "list", sounds: [], async createEmbeddedDocuments(_, [data]) {
    paths.push(data.path);
    return [data];
  } };
  const dir = () => "music";
  const identity = value => value;
  const noop = async () => {};
  const Direct = Function("uploadMusicFile", "ensureTrack", "musicUploadDir", "ensureUploadDir",
    "sanitizeFileName", "resolveUploadTarget", "stripExt", "baseNameOf", "return class {" + direct + "}")(
    uploadMusicFile, ensureTrack, dir, noop, identity, async () => ({ name: "song.mp3", path: "music/song.mp3" }),
    identity, identity);
  const app = new Direct();
  app.playlist = playlist;
  const finish = Function("uploadMusicFile", "ensureTrack", "musicUploadDir", "ensureDirectory",
    "pickSharedPlaylist", "stripExt", "return " + proxy)(uploadMusicFile, ensureTrack, dir, noop, () => playlist, identity);
  for (const upload of [
    () => app._directUpload({ name: "song.mp3", size: 1 }),
    () => finish({ chunks: ["a"], targetName: "song.mp3" }),
  ]) {
    paths.length = 0;
    for (result of [false, undefined, {}, { path: " " }]) await assert.rejects(upload, /Music.reason4/);
    assert.deepEqual(paths, []);
    result = { path: "music/server-name.mp3" };
    await upload();
    assert.deepEqual(paths, [result.path]);
  }
  playlist.createEmbeddedDocuments = async () => [];
  await assert.rejects(app._directUpload({ name: "song.mp3", size: 1 }), /trackFailed/);
  const registration = read("fe-music.js").match(/^function registerSocket\(\) \{[\s\S]*?^\}/m)[0];
  const replies = [];
  let listener;
  const game = { user: { id: "gm" }, socket: {
    on: (_, fn) => { listener = fn; }, emit: (_, msg) => replies.push(msg),
  } };
  const uploads = new Map();
  Function("game", "MUSIC_SOCKET", "MUSIC_MSG", "isPrimaryActiveGm", "feResolveSocketSender", "uploads",
    "listMissingIndices", "gmHandleUploadFinish", "feLocalize", "cleanupUpload", registration + "\nregisterSocket();")(
    game, MUSIC_SOCKET, MUSIC_MSG, () => true, id => ({ id }), uploads, () => [], finish, identity,
    id => uploads.delete(id));
  for (const [fileResult, reason] of [[false, "FE.Music.reason4"], [{ path: "music/song.mp3" }, "FE.MusicShared.trackFailed"]]) {
    result = fileResult;
    uploads.set("one", { fromUserId: "player", chunks: ["a"], targetName: "song.mp3" });
    await listener({ type: MUSIC_MSG.UP_FINISH, uploadId: "one" }, "player");
    assert.deepEqual(replies.splice(0), [{ type: MUSIC_MSG.UP_ERR, authorityId: "gm", toUserId: "player", uploadId: "one", reason }]);
    assert.equal(uploads.size, 0);
  }
});
