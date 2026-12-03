// Error codes the UI knows how to explain:
//   bad_code, rate_limited, username_taken, profile_exists, awaiting_reply, blocked,
//   knock_limit, buzz_locked, buzz_slow, network
export class RoostError extends Error {
  constructor(code, detail) {
    super(detail || code);
    this.code = code;
  }
}
