"""Run: .venv\\Scripts\\python -m tests.test_email_apply   (plain asserts, offline: which listings take applications by email)"""
from unlockd.apply import email_apply

yes = {
    "Interested candidates, please send your CV to hr@kedaidata.my by 30 Dec.": "hr@kedaidata.my",
    "Email your resume and transcript to careers@acme.com.my": "careers@acme.com.my",
    "How to apply: talent@sunway-labs.com": "talent@sunway-labs.com",
    "Apply by email with your portfolio.\nApplications to: jobs@studio.my.": "jobs@studio.my",
    "Kindly submit your application and cover letter to recruit.intern@bank.com.my": "recruit.intern@bank.com.my",
}
for text, addr in yes.items():
    assert email_apply({"description": text}) == addr, (text, email_apply({"description": text}))

no = ["For questions about this role, contact info@acme.com.", "Apply on our careers portal. Our office: hello@acme.com",
      "Send your CV to noreply@acme.com", "We value privacy: privacy@acme.com handles data requests.", "No address at all."]
for text in no:
    assert email_apply({"description": text}) == "", (text, email_apply({"description": text}))

# a mailto: apply link wins, from the listing url or the apply links (stored as JSON text or a list)
assert email_apply({"url": "mailto:hr@acme.my?subject=Intern", "description": ""}) == "hr@acme.my"
assert email_apply({"url": "https://acme.my/jobs/1", "apply_links": '[{"url": "mailto:jobs%40acme.my"}]'}) == "jobs@acme.my"
assert email_apply({"apply_links": [{"url": "https://acme.my/apply"}], "description": "Apply on the site."}) == ""
assert email_apply(None) == "" and email_apply({"url": "mailto:not-an-address"}) == ""
print("test_email_apply: all checks passed")
