/** Saves a document only if its version is still the one that was read, and with it when the timer has to look at it next. */
export const SAVE = `
-- KEYS: user, due.  ARGV: expected version, next version, document, seconds to keep it or '' for no change, userId, when the timer looks in ms or ''
-- returns 1 saved, 0 clash, -1 missing
local v = redis.call('HGET', KEYS[1], 'v')
if ARGV[1] == '0' then
  if v then return 0 end
elseif not v then
  return -1
elseif v ~= ARGV[1] then
  return 0
end
redis.call('HSET', KEYS[1], 'v', ARGV[2], 'd', ARGV[3])
if ARGV[4] ~= '' then redis.call('EXPIRE', KEYS[1], tonumber(ARGV[4])) end
if ARGV[6] == '' then redis.call('ZREM', KEYS[2], ARGV[5]) else redis.call('ZADD', KEYS[2], ARGV[6], ARGV[5]) end
return 1
`;

/** The people whose time has come, the longest waiting first. */
export const DUE = `
-- KEYS: due.  ARGV: now in ms, how many
return redis.call('ZRANGEBYSCORE', KEYS[1], '-inf', ARGV[1], 'LIMIT', 0, tonumber(ARGV[2]))
`;

/** Takes out people who are gone. */
export const FORGET = `
-- KEYS: due.  ARGV: userIds
return redis.call('ZREM', KEYS[1], unpack(ARGV))
`;
