import unittest
from datetime import datetime,timezone,timedelta
from tgsl_live_status import probe,CHANNEL
NOW=datetime(2026,12,21,7,0,tzinfo=timezone.utc)
VID="abc123DEF_-"
def live_item(live=True):
    return {"id":VID,"snippet":{"channelId":CHANNEL,"liveBroadcastContent":"live" if live else "none"},
            "liveStreamingDetails":{"actualStartTime":"2026-12-21T06:00:00Z",**({} if live else {"actualEndTime":"2026-12-21T06:59:00Z"})}}
class TestProbe(unittest.TestCase):
    def test_live_detected_from_playlist(self):
        calls=[]
        def api(kind,params):
            calls.append(kind)
            return {"items":[{"contentDetails":{"videoId":VID}}]} if kind=="playlistItems" else {"items":[live_item()]}
        data=probe(api,{},NOW,False)
        self.assertTrue(data["p_live"]); self.assertTrue(data["p_confirmed"]);self.assertEqual(data["p_video_id"],VID)
        self.assertEqual(calls,["playlistItems","videos"])
    def test_booking_not_proof_of_live(self):
        data=probe(lambda *_:{"items":[]},{},NOW,True)
        self.assertFalse(data["p_live"]);self.assertTrue(data["p_confirmed"])
    def test_ended_stream_not_live(self):
        def api(kind,params):
            return {"items":[live_item(False)]} if kind=="videos" else {"items":[]}
        data=probe(api,{"video_id":VID},NOW,True)
        self.assertFalse(data["p_live"])
    def test_search_quota_guard(self):
        calls=[]
        def api(kind,params):
            calls.append(kind);return {"items":[]}
        previous={"search_day":NOW.astimezone(__import__("zoneinfo").ZoneInfo("America/Los_Angeles")).date().isoformat(),"search_count":60}
        d=probe(api,previous,NOW,True)
        self.assertNotIn("search",calls);self.assertFalse(d["p_confirmed"])
    def test_search_failure_is_unconfirmed(self):
        def api(kind,params):
            if kind=="search": raise RuntimeError("quota")
            return {"items":[]}
        old={"confirmed":True,"live":False,"checked_at":(NOW-timedelta(minutes=20)).isoformat(),
             "last_search_at":(NOW-timedelta(minutes=20)).isoformat()}
        d=probe(api,old,NOW,True)
        self.assertFalse(d["p_confirmed"]);self.assertEqual(d["p_search_count"],1)
    def test_day_budget_resets(self):
        old={"search_day":"2026-12-19","search_count":60}
        d=probe(lambda *_:{"items":[]},old,NOW,True)
        self.assertEqual(d["p_search_count"],1)
if __name__=="__main__": unittest.main()
