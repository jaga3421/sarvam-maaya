/** Checks every cap and reserves in one step, so two calls cannot both take the last minute. */
export const RESERVE = `
-- KEYS: total, day, live, call.  ARGV: callId, minutes, nowSeconds, liveUntilSeconds, daily, build, live, callJson
if redis.call('EXISTS', KEYS[4]) == 1 then return 'ok' end
redis.call('ZREMRANGEBYSCORE', KEYS[3], '-inf', ARGV[3])
if redis.call('ZCARD', KEYS[3]) >= tonumber(ARGV[7]) then return 'live' end
if tonumber(redis.call('GET', KEYS[2]) or '0') + tonumber(ARGV[2]) > tonumber(ARGV[5]) then return 'daily' end
if tonumber(redis.call('GET', KEYS[1]) or '0') + tonumber(ARGV[2]) > tonumber(ARGV[6]) then return 'build' end
redis.call('INCRBY', KEYS[1], ARGV[2])
redis.call('INCRBY', KEYS[2], ARGV[2])
redis.call('EXPIRE', KEYS[2], 259200)
redis.call('ZADD', KEYS[3], ARGV[4], ARGV[1])
redis.call('SET', KEYS[4], ARGV[8], 'EX', 259200)
return 'ok'
`;

/** The same caps in the same order, but it only looks. */
export const CHECK = `
-- KEYS: total, day, live.  ARGV: minutes, nowSeconds, daily, build, live
if redis.call('ZCOUNT', KEYS[3], '(' .. ARGV[2], '+inf') >= tonumber(ARGV[5]) then return 'live' end
if tonumber(redis.call('GET', KEYS[2]) or '0') + tonumber(ARGV[1]) > tonumber(ARGV[3]) then return 'daily' end
if tonumber(redis.call('GET', KEYS[1]) or '0') + tonumber(ARGV[1]) > tonumber(ARGV[4]) then return 'build' end
return 'ok'
`;
