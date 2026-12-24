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

Keep two Super Admins, so one lost password does not lock the team out. If both are lost, reset one
password in the Supabase dashboard under Authentication > Users.
