import unittest

from pydantic import ValidationError

from backend.app.schemas_auth import LoginRequest, RegisterRequest


class SchemaTest(unittest.TestCase):
    def test_all_three_fields_are_required(self) -> None:
        with self.assertRaises(ValidationError):
            RegisterRequest(email="a@b.com", password="short", display_name="x")
        with self.assertRaises(ValidationError):
            RegisterRequest(email="a@b.com", password="example-password", display_name="   ")
        with self.assertRaises(ValidationError):
            RegisterRequest(email="not-an-email", password="example-password", display_name="x")

    def test_an_email_has_to_look_like_an_address(self) -> None:
        # Nothing in this app ever sends mail, so the grammar is the only
        # thing standing between a typo and an account nobody can reach.
        typos = (
            "test",
            "123456",
            "abc@",
            "@.com",
            "a@.com",
            "test@.",
            "a@b.",
            "a@b..",
            "a@@b.com",
            "a b@c.com",
            "a@b.c",
            "a@b..com",
            "a@-b.com",
            "a@b-.com",
            ".a@b.com",
            "a.@b.com",
            "a..b@c.com",
            "a@b.com/x",
        )
        for bad in typos:
            with self.assertRaises(ValidationError, msg=bad):
                RegisterRequest(email=bad, password="example-password", display_name="x")
            with self.assertRaises(ValidationError, msg=bad):
                LoginRequest(email=bad, password="example-password")

        for good in (
            "buyer@example.com",
            "first.last+tag@sub.example.org",
            "张三@例子.公司",
        ):
            request = RegisterRequest(email=good, password="example-password", display_name="x")
            self.assertEqual(request.email, good.strip().lower())
