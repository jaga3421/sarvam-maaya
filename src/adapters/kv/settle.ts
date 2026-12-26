/** Replaces a reservation with the minutes used, once. */
export const SETTLE = `
-- KEYS: total, day, live, call, everybody's day.  ARGV: callId, minutes used
-- returns 1 settled, 0 nothing to do
local saved = redis.call('GET', KEYS[4])
if not saved then return 0 end
local record = cjson.decode(saved)
if record.settled then return 0 end
local change = string.format('%d', tonumber(ARGV[2]) - record.minutes)
redis.call('INCRBY', KEYS[1], change)
if redis.call('EXISTS', KEYS[2]) == 1 then redis.call('INCRBY', KEYS[2], change) end
if redis.call('EXISTS', KEYS[5]) == 1 then redis.call('INCRBY', KEYS[5], change) end
redis.call('ZREM', KEYS[3], ARGV[1])
-- Nothing was used, so the same call may reserve again and every cap is checked.
if tonumber(ARGV[2]) == 0 then
  redis.call('DEL', KEYS[4])
  return 1
end
record.minutes = tonumber(ARGV[2])
record.settled = true
redis.call('SET', KEYS[4], cjson.encode(record), 'KEEPTTL')
return 1
`;

/** Frees the place of a call that is over. */
export const RELEASE = `
-- KEYS: live.  ARGV: callId
return redis.call('ZREM', KEYS[1], ARGV[1])
`;
