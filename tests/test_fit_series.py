import io
import unittest
import zipfile

from app.fit_series import MAX_POINTS, _bucket, parse_fit_zip


class FitSeriesTest(unittest.TestCase):
    def test_bucket_keeps_short_series_untouched(self):
        data = [(0.0, 100.0), (10.0, 110.0)]
        self.assertEqual(_bucket(data, 120), data)

    def test_bucket_reduces_long_series_and_keeps_order_and_mean(self):
        data = [(float(t), float(t % 50)) for t in range(3000)]
        out = _bucket(data, MAX_POINTS)
        self.assertLessEqual(len(out), MAX_POINTS)
        self.assertEqual([p[0] for p in out], sorted(p[0] for p in out))
        self.assertAlmostEqual(sum(v for _, v in out) / len(out), sum(v for _, v in data) / len(data), delta=2)

    def test_zip_without_fit_file_gives_empty_series(self):
        buf = io.BytesIO()
        with zipfile.ZipFile(buf, "w") as z:
            z.writestr("readme.txt", "bez dat")
        s = parse_fit_zip(buf.getvalue())
        self.assertEqual(s["hr"], [])
        self.assertEqual(s["pace"], [])


if __name__ == "__main__":
    unittest.main()
