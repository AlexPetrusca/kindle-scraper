"""Test that all modules can be imported correctly."""

import sys
import unittest


class ImportTests(unittest.TestCase):
    def test_kfxlib_yj_book(self):
        """Test YJ_Book class is available from kfxlib."""
        from kfxlib import YJ_Book, KFXDRMError
        self.assertTrue(callable(YJ_Book))

    def test_dedrm_imports(self):
        """Test dedrm package imports."""
        from dedrm.drmion import DRMION_SIGNATURE, CONT_SIGNATURE
        # Check the signatures are correct
        self.assertIn(b'DRMION', DRMION_SIGNATURE)


if __name__ == "__main__":
    unittest.main()
