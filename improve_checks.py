"""Offline improvement backlog. Run each case against the installed and proposed parsers."""
import unittest
from Swarmstead import tasks


class ParserChecks(unittest.TestCase):
    def test_heading(self):
        """Ignore a Markdown heading by itself. Keep a heading as context when there is a real prompt."""
        with self.assertRaises(ValueError):
            tasks.make_plan("# My task list\n\n## Today")
        self.assertIn("Create calc.py", tasks.make_plan("# Today\nCreate calc.py")["goal"])

    def test_checked_parent(self):
        """Skip the entire indented subtree of a checked item, including unchecked sub-bullets."""
        plan = tasks.make_plan("- [x] Done\n  - [ ] stale action\n    * deeper\n- [ ] Keep this")
        self.assertEqual(plan["goal"], "T01. Keep this")

    def test_markdown_box(self):
        """Reject an empty bare checkbox instead of treating it as a prompt. Keep valid bare checkboxes."""
        with self.assertRaises(ValueError):
            tasks.make_plan("[ ]")
        self.assertEqual(tasks.make_plan("[ ] Useful task")["goal"], "T01. Useful task")

    def test_same_line(self):
        """Recognise a test-writing assignment beginning with 'Please write tests' as QA work."""
        self.assertEqual(tasks.make_plan("Please write tests for parser.py")["members"][0]["id"], "qa")
        self.assertEqual(tasks.make_plan("Build a calculator")["members"][0]["id"], "builder")

    def test_wording(self):
        """Route 'Create a user manual' to the documentation worker while keeping implementation requests with builder."""
        self.assertEqual(tasks.make_plan("Create a user manual for the CLI")["members"][0]["id"], "docs")
        self.assertEqual(tasks.make_plan("Create a CLI utility")["members"][0]["id"], "builder")


if __name__ == "__main__":
    unittest.main(verbosity=2)
