"""Read YouTube status and publish through an access-restricted Supabase RPC."""
import json
import os
import re
import urllib.parse
import urllib.request
from datetime import datetime, timezone, timedelta
from zoneinfo import ZoneInfo

CHANNEL = "UC-WJOLQudbw8xO7WclLjd2Q"
SEARCH_LIMIT = 60
UTC = timezone.utc
PACIFIC = ZoneInfo("America/Los_Angeles")

def parse_time(value):
    try:
        return datetime.fromisoformat(value.replace("Z", "+00:00"))
    except (AttributeError, ValueError):
        return None

def request_json(url, headers, payload=None):
    request = urllib.request.Request(url, data=None if payload is None else json.dumps(payload).encode(),
                                     headers=headers, method="GET" if payload is None else "POST")
    # Avoid logging the full URL or any credential-bearing exception text.
    try:
        with urllib.request.urlopen(request, timeout=25) as response:
            return json.load(response)
    except Exception as exc:
        raise RuntimeError(f"HTTP request failed ({type(exc).__name__}, code={getattr(exc, 'code', 'unknown')})") from None

def confirm_video(api, ids):
    ids = list(dict.fromkeys(x for x in ids if isinstance(x, str) and x))
    if not ids:
        return ""
    for item in api("videos", {"part":"snippet,liveStreamingDetails", "id":",".join(ids[:50])}).get("items", []):
        details = item.get("liveStreamingDetails", {})
        snippet = item.get("snippet", {})
        if (snippet.get("channelId") == CHANNEL and details.get("actualStartTime")
                and not details.get("actualEndTime") and snippet.get("liveBroadcastContent") == "live"):
            video = item.get("id", "")
            if re.fullmatch(r"[A-Za-z0-9_-]{11}", video):
                return video
    return ""

def probe(api, previous, now, in_booking):
    """Confirm an actual broadcast, never manufacture one from a booking."""
    day = now.astimezone(PACIFIC).date().isoformat()
    search_count = int(previous.get("search_count") or 0) if previous.get("search_day") == day else 0
    last_search = parse_time(previous.get("last_search_at"))
    video_id = confirm_video(api, [previous.get("video_id")])
    if not video_id:
        playlist = api("playlistItems", {"part":"contentDetails","playlistId":"UU"+CHANNEL[2:],"maxResults":25})
        video_id = confirm_video(api, [x.get("contentDetails",{}).get("videoId") for x in playlist.get("items",[])])
    search_completed = False
    search_attempted = False
    search_gap = 180 if in_booking else 1200
    if not video_id and search_count < SEARCH_LIMIT and (not last_search or (now-last_search).total_seconds() >= search_gap):
        # Reserve a search before attempting the request; even failed searches may consume quota.
        search_attempted = True
        search_count += 1
        last_search = now
        try:
            data = api("search", {"part":"snippet","channelId":CHANNEL,"eventType":"live","type":"video","maxResults":10})
            video_id = confirm_video(api, [x.get("id",{}).get("videoId") for x in data.get("items",[])])
            search_completed = True
        except RuntimeError:
            # The last-known video and uploads were successfully checked, but discovery failed.
            # Store the consumed search allowance and report unconfirmed rather than false live/offline.
            pass
    # An explicit negative search or a recently confirmed offline check stays valid briefly.
    prev_checked = parse_time(previous.get("checked_at"))
    previous_offline = (not search_attempted and previous.get("confirmed") is True and previous.get("live") is False
                        and prev_checked and last_search and (now-last_search).total_seconds() < search_gap)
    return {"p_confirmed":bool(video_id or search_completed or previous_offline),
            "p_live":bool(video_id), "p_video_id":video_id,
            "p_checked_at":now.isoformat(), "p_last_search_at":last_search.isoformat() if last_search else None,
            "p_search_day":day, "p_search_count":search_count}

def main():
    base = os.environ["SUPABASE_URL"].rstrip("/")
    service = os.environ["SUPABASE_KEY"]
    yt_key = os.environ["YOUTUBE_API_KEY"]
    headers = {"apikey":service,"Authorization":"Bearer "+service,"Accept":"application/json","Content-Type":"application/json"}
    def db(path, params=None, payload=None):
        query = ("?"+urllib.parse.urlencode(params)) if params else ""
        return request_json(base+"/rest/v1/"+path+query, headers, payload)
    def api(endpoint, params):
        return request_json("https://www.googleapis.com/youtube/v3/"+endpoint+"?"+urllib.parse.urlencode({**params,"key":yt_key}),
                            {"Accept":"application/json"})
    now = datetime.now(UTC)
    rows = db("tgsl_live_status", {"select":"*","channel_id":"eq."+CHANNEL})
    previous = rows[0] if rows else {}
    # A booking only increases discovery frequency; it never proves a stream is live.
    bookings = db("simulator_bookings", {"select":"id","booking_type":"ilike.livestream*",
             "start_time":"lte."+(now+timedelta(minutes=15)).isoformat(),
             "end_time":"gte."+(now-timedelta(minutes=15)).isoformat(),"limit":"1"})
    status = probe(api, previous, now, bool(bookings))
    db("rpc/tgsl_publish_live_status", payload=status)
    print(json.dumps({"live":status["p_live"],"confirmed":status["p_confirmed"],
                      "checkedAt":status["p_checked_at"],"searchCount":status["p_search_count"]}))

if __name__ == "__main__":
    main()
