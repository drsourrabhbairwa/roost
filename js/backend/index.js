// Picks the live Supabase backend when config.js has keys, otherwise the in-browser demo.
//
// Every backend exposes the same shape:
//   mode                      "supabase" | "demo"
//   auth.getSession()         -> { userId, email } | null
//   auth.sendCode(email, o)   -> { demoCode? }
//   auth.verifyCode(email, c) -> { userId, email }
//   auth.signOut()
//   profiles.getMine() / create() / setUsername() / setKeys() / find() / byIds() / eraseMe()
//   contacts.list() / add() / remove()
//   blocks.list() / add() / remove()
//   conversations.list()      -> [{ peer, firstSender, opened, lastActivity }]
//   messages.heads() / thread() / send() / clearThread() / since() / subscribe()
import { CONFIG } from "../../config.js";

export async function createBackend() {
  if (CONFIG.supabaseUrl && CONFIG.supabaseAnonKey) {
    return (await import("./supabase.js")).createSupabaseBackend();
  }
  return (await import("./demo.js")).createDemoBackend();
}
