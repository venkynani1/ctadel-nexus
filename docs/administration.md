# Administration

**Adding someone.** Administration > Users > Add a user. Copy the temporary password shown once and
share it privately. They must replace it before they can open anything.

**Roles.** Super Admin has everything and cannot be restricted. Admin runs enquiries, evaluations,
feedback and reports. Viewer reads. Change Admin and Viewer under Role permissions.

**One person needs something different.** Open the user and set Allow or Deny. "Role: yes/no" follows the role.

**Someone leaves.** Open the user and set Status to Inactive. Their next click is refused, and their
history stays. Users are never deleted.

**Forgotten password.** Open the user and choose Reset password.

**Safeguards enforced by the database.** Only a Super Admin can change permissions or another Super
Admin. The last active Super Admin cannot be removed. Audit log entries cannot be edited or deleted.

**AI provider.** A Super Admin connects it under Administration > AI provider. Choose Anthropic Claude, or any
service with an OpenAI-style interface, enter its key and choose Test and save. The provider may charge
for each request. Without one, requirements can still be typed in. Requirement text, files and
screenshots that people choose to read are sent to the provider. Vendor lists and rates are not. The
default model, `claude-opus-5-6`, requires the provider to keep requests for 30 days.

**AI Assistant.** It needs an AI provider and the AI Assistant permission. It answers from the records that person may
see, can only look things up, and shows which lookups it used. For each question, the question and the matching
records are sent to the provider. These can include trainer names, scores and, for people who may see them, vendor
rates. Turn the permission off under Role permissions if that is not wanted. Each person can ask 40 questions an hour. Check
important figures on the module's own page, because an AI can still misread a question.

**Audit log.** Administration > Audit log can be filtered by area, person, date and text, and exported to Excel (up to 10,000 rows).
It records who asked the assistant and which lookups ran, not the question. An import is logged as one entry with its
counts.

**Document Repository.** Lists generated documents, uploaded quotations and trainer profiles, workbooks and enquiries. Archiving hides
a document and it can be restored. Nothing is deleted. The page shows how much of the 500 MB is used.

**Vendors.** By default only a Super Admin adds, changes or imports vendors and records quotations.
Admins can view and export vendors and see rates. Allow more under Role permissions or for one person.

Keep two Super Admins, so one lost password does not lock the team out. If both are lost, reset one
password from a computer set up as in [Local development](local-development.md), with the live `DATABASE_URL`: `npm run reset-password -- name@example.com`.
