import base64,unittest
from liveness import movement,verify,frame_plan,blink_transition
class LivenessRules(unittest.TestCase):
 def test_three_prompts_only(self):
  plan=frame_plan(['turn_left','turn_right','blink'])
  self.assertEqual(plan,['neutral','turn_left','turn_right','blink_closed','blink_open'])
  for invalid in [['turn_left','turn_right','closer'],['blink','blink','turn_left'],['turn_left']]:
   with self.assertRaises(ValueError):frame_plan(invalid)
 def test_gentle_turns_without_neutral_resets(self):
  plan=frame_plan(['turn_left','turn_right','blink'])
  self.assertTrue(movement(plan,[0,.13,-.13,0,0],[1]*5))
  self.assertFalse(movement(plan,[0]*5,[1]*5))
  self.assertFalse(movement(plan,[0,-.13,.13,0,0],[1]*5))
 def test_both_eyes_must_close_and_reopen(self):
  plan=frame_plan(['blink','turn_right','turn_left'])
  self.assertTrue(blink_transition(plan,[[.05,.05],[.9,.9],[.08,.06],None,None]))
  self.assertFalse(blink_transition(plan,[[.05,.05],[.05,.05],[.05,.05],None,None]))
  self.assertFalse(blink_transition(plan,[[.05,.05],[.9,.1],[.08,.06],None,None]))
  self.assertFalse(blink_transition(plan,[[.05,.05],[.9,.9],[.9,.9],None,None]))
  self.assertFalse(blink_transition(plan,[[.9,.9],[.9,.9],[.05,.05],None,None]))
 def test_identical_frames(self):
  with self.assertRaisesRegex(ValueError,'Repeated identical'):
   verify({'frames':[base64.b64encode(b'same').decode()]*5,'steps':['turn_left','turn_right','blink']})
if __name__=='__main__':unittest.main()
