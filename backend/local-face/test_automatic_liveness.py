import unittest
from automatic_liveness import temporal_signals,assessment,clip_metadata
class AutomaticRules(unittest.TestCase):
 def test_natural_blink_is_observed_without_instructions(self):
  result=temporal_signals([[.1,.1],[.8,.8],[.1,.1]],[0]*12)
  self.assertTrue(result['blinkObserved']);self.assertTrue(result['motionEvidenceObserved'])
 def test_unchanged_still_is_inconclusive_even_if_passive_model_matches(self):
  signals=temporal_signals([[.1,.1]]*20,[.01]*20)
  self.assertFalse(signals['motionEvidenceObserved']);self.assertEqual(assessment(True,True,False),'inconclusive')
 def test_camera_motion_is_only_supporting_evidence_and_other_checks_still_required(self):
  self.assertTrue(temporal_signals([[.1,.1]]*20,[i*.01 for i in range(20)])['naturalMotionObserved'])
  self.assertEqual(assessment(False,True,True),'not_matched');self.assertEqual(assessment(True,False,True),'screening_not_confirmed')
 def test_metadata_limits_reject_stills_long_or_oversized_clips(self):
  clip_metadata(30,240,640,480)
  for values in [(30,1,640,480),(30,900,640,480),(30,240,4096,2160),(0,240,640,480),(float('nan'),240,640,480)]:
   with self.assertRaises(ValueError):clip_metadata(*values)
if __name__=='__main__':unittest.main()
