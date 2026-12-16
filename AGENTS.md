# Local engineering agreement

Read the [standards](docs/baseline/docs/engineering.md), roadmap and relevant specifications first. Use synthetic data only. Define acceptance, demonstrate a failing behaviour test, implement, verify, self-review, update BUILD_LOG.md and the parent planning work log, then make focused verified local commits. Record blocked checks honestly. Only push to origin with the owner’s explicit permission. Creating a remote, merging, deploying, migration of real data, paid services and external processing require their own authorization. Preserve the private planning parent outside Git. Respect the owner checkpoints in the roadmap review.

For changes to consequential writes, follow the [intent-preservation playbook](docs/intent-preservation.md). Test the next interaction after a conflict and verify durable outcomes in the service and browser gates.
