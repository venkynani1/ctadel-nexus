# Administration

**Adding someone.** Administration > Users > Add a user. Copy the temporary password shown once and
share it privately. They must replace it before they can open anything.

**Roles.** Super Admin has everything and cannot be restricted. Admin runs enquiries, evaluations,
feedback and reports. Viewer reads. Change Admin and Viewer under Role permissions.

**One person needs something different.** Open the user and set Allow or Deny. "Role: yes/no" follows the role.

**Someone leaves.** Open the user and set Status to Inactive. Their next click is refused, and their
history stays. Users are never deleted.

**Forgotten password.** Open the user and choose Reset password.

**Signed-in devices and activity.** The page of a user lists the devices they are signed in on and what they did last. Sign out on every
device ends all their sessions at once.

**Safeguards enforced by the database.** Only a Super Admin can change permissions or another Super
Admin. The last active Super Admin cannot be removed. Audit log entries cannot be edited or deleted.

**AI provider.** A Super Admin connects it under Administration > AI provider. Choose Anthropic Claude, or any
service with an OpenAI-style interface, enter its key and choose Test and save. The provider may charge
for each request. Without one, requirements can still be typed in. Requirement text, files and
screenshots that people choose to read, comments they choose to tidy, and training rows that look alike are sent to the
provider. The default model, `claude-opus-5-6`, requires the provider to keep requests for 30 days.

**Audit log.** Administration > Audit log can be filtered by area, person, date and text, and exported to Excel (up to 10,000 rows).
An import of a workbook or of feedback comments is logged as one entry with its counts, without the comments.

Keep two Super Admins, so one lost password does not lock the team out. If both are lost, reset one
password from a computer set up as in [Local development](local-development.md), with the live `DATABASE_URL`: `npm run reset-password -- name@example.com`.
