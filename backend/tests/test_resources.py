import unittest

from pydantic import ValidationError

from backend.app.schemas_resources import PersonalInfo, UserCreate


class SchemaTest(unittest.TestCase):
    def test_user_email_must_look_like_an_address(self) -> None:
        for bad in ("test", "123", "abc@", "a@.com"):
            with self.assertRaises(ValidationError, msg=bad):
                UserCreate(email=bad, display_name="Student")

    def test_contact_email_is_checked_once_answered(self) -> None:
        self.assertEqual(PersonalInfo().email, "")
        self.assertEqual(PersonalInfo(email="   ").email, "")
        with self.assertRaises(ValidationError):
            PersonalInfo(email="123456")
        self.assertEqual(
            PersonalInfo(email=" Liu@Example.com ").email, "liu@example.com"
        )
