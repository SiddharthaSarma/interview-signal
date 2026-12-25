# Deep Learning — Interview Guide

A practical review of the mechanics interviewers actually probe: tensor shapes, backpropagation, optimization, architectures, regularization, and how to debug a model that will not learn.

> **Interview reality:** You rarely need to derive every gradient on a whiteboard. You do need to explain what each component does, predict common failure modes, and debug training systematically instead of randomly changing knobs.

> **Read alongside:** [Mathematics, Probability & Statistics for ML](ai-math-foundations.md) covers the Jacobians, covariance/SVD, and numerical-stability derivations behind backprop and attention; [Pretraining, Scaling & Distributed Training](ai-pretraining-distributed-training.md) extends the GPU-memory and batch-size basics into full training runs.

---

## Table of Contents
1. [Tensors and Shapes](#tensors-and-shapes)
2. [Forward Pass Loss Backprop and Gradient Descent](#forward-pass-loss-backprop-and-gradient-descent)
3. [Optimizers](#optimizers)
4. [Learning Rate and Schedules](#learning-rate-and-schedules)
5. [Activation Functions](#activation-functions)
6. [Weight Initialization](#weight-initialization)
7. [Normalization](#normalization)
8. [Dropout Weight Decay and Early Stopping](#dropout-weight-decay-and-early-stopping)
9. [Convolutional Neural Networks](#convolutional-neural-networks)
10. [RNNs LSTMs and GRUs](#rnns-lstms-and-grus)
11. [Embeddings](#embeddings)
12. [Encoders and Decoders](#encoders-and-decoders)
13. [Attention Intuition](#attention-intuition)
14. [Transformers at a High Level](#transformers-at-a-high-level)
15. [Transfer Learning](#transfer-learning)
16. [GPU Memory and Batch Size Basics](#gpu-memory-and-batch-size-basics)
17. [Vanishing and Exploding Gradients](#vanishing-and-exploding-gradients)
18. [Debugging Training](#debugging-training)
19. [Common Interview Questions](#common-interview-questions)
20. [Quick Revision Checklist](#quick-revision-checklist)

---

## Tensors and Shapes

Deep learning code is mostly moving and transforming arrays of numbers. A **tensor** is the general name for those arrays, and shape errors are among the most common implementation bugs—so interviews expect you to track dimensions explicitly.

A **tensor** is an n-dimensional array. In interviews, always track three properties: **shape**, **dtype**, and **device** (CPU/GPU).

| Data | Typical shape | Meaning |
|---|---|---|
| Image batch | `(B, C, H, W)` | Batch, channels, height, width (PyTorch convention) |
| Token IDs | `(B, T)` | Batch, sequence length |
| Hidden states | `(B, T, D)` | Batch, time/tokens, features/embedding dimension |
| Weight matrix | `(D_in, D_out)` or `(D_out, D_in)` | Orientation depends on the layer convention |

Core shape rules:
- **Matmul:** `(B, T, D) @ (D, D') -> (B, T, D')`. The inner dimensions must match.
- **Broadcasting:** dimensions of size 1 or missing leading dimensions are expanded, e.g. adding a bias `(D,)` to `(B, T, D)`.
- **Reshape/view:** element count is preserved; know which axis you are flattening. A `reshape` after a transpose may copy data.
- **Dtype matters:** `float32` is the default; `float16`/`bfloat16` reduce memory and can speed up supported hardware, with different range/precision tradeoffs.

## Forward Pass Loss Backprop and Gradient Descent

Training a neural network means repeatedly adjusting weights so predictions get less wrong. One step does four jobs: predict, score the error, assign blame to each weight, then update—like tasting a soup and adjusting the seasoning.

The training loop has four distinct jobs:
1. **Forward pass:** compute predictions, caching intermediate activations.
2. **Loss:** reduce prediction error to a scalar. MSE/Huber for regression; cross-entropy for classification; binary cross-entropy with logits for binary/multilabel.
3. **Backward pass:** apply the chain rule in reverse to compute `∂loss/∂parameter` for every trainable parameter.
4. **Optimizer step:** update parameters using those gradients.

**Backpropagation does not update weights.** It only computes gradients; the optimizer updates weights. This separation matters for gradient accumulation and clipping. For the Jacobian/chain-rule view and a hand-checkable logistic update, see [Mathematics, Probability & Statistics for ML](ai-math-foundations.md).

Canonical PyTorch-style loop:

```python
for x, y in train_loader:
    optimizer.zero_grad()      # clear gradients from the previous step
    logits = model(x)          # forward pass
    loss = criterion(logits, y)
    loss.backward()            # backprop: populate .grad
    optimizer.step()           # update parameters
```

## Optimizers

The optimizer is the rule that turns gradients into actual weight changes. Optimizers differ in how they scale and smooth those steps, which changes convergence speed, stability, and tuning needs.

| Optimizer | Update intuition | Strengths | Watch-outs |
|---|---|---|---|
| **SGD** | `θ ← θ − η∇L` | Simple, strong baseline with tuning | Sensitive to LR and feature scaling; slow in ravines |
| **SGD + momentum** | Accumulate a velocity of past gradients, then step | Damps oscillation, accelerates consistent directions | Momentum and LR still need tuning |
| **Adam** | Per-parameter step from first and second gradient moments, with bias correction | Fast, robust default on many problems | Can generalize differently from SGD; interacts with L2 regularization |
| **AdamW** | Adam with weight decay decoupled from the gradient update | Standard default for Transformers and many modern models | Still needs LR/weight-decay tuning |

Adam typically uses `β1 = 0.9`, `β2 = 0.999`, and a small `epsilon`; `m` tracks gradient direction, `v` tracks gradient scale, giving an update approximately `η · m̂ / (√v̂ + ε)`.

**Interview answer:** start with AdamW for most Transformer work; use SGD+momentum as a serious baseline for many vision setups. There is no universally best optimizer—compare at a fixed tuning budget.

## Learning Rate and Schedules

The learning rate is the step size for each weight update: too large and training can overshoot or diverge, too small and it can stall. A schedule changes that step size over training—larger steps early, smaller steps later.

The **learning rate (LR)** is usually the highest-impact hyperparameter.

| Observation | Likely LR issue |
|---|---|
| Loss oscillates wildly or becomes NaN | LR too high (or numerical/data bug) |
| Loss decreases extremely slowly | LR too low, or optimization is poorly conditioned |
| Training loss plateaus early | LR too low, underfitting, or wrong objective |
| Validation loss rises while training loss falls | Overfitting; LR decay may help but will not fix bad data |

Common schedules:
- **Step decay:** multiply LR by a factor every N epochs; simple and effective.
- **Cosine decay:** smoothly reduce LR toward a small value; common in modern training recipes.
- **Warmup:** start small and increase for the first steps/epochs. Important for Transformers and large-batch training because early gradients/statistics are unstable.

Tune LR on a **log scale** (e.g., `1e-5, 3e-5, 1e-4, 3e-4`). When changing batch size significantly, revisit LR and warmup rather than assuming the old values transfer. Schedulers step per iteration or per epoch depending on configuration—mixing those up is a classic bug.

## Activation Functions

Each neuron computes a weighted sum of its inputs and then applies an activation function, which decides what signal passes to the next layer. Nonlinear activations let stacked layers learn curves and interactions instead of collapsing into one straight-line relationship.

| Activation | Range / behavior | Typical role |
|---|---|---|
| **Sigmoid** | `(0, 1)`, saturates at both ends | Binary output probability; rarely used in deep hidden layers |
| **Tanh** | `(-1, 1)`, zero-centered, saturates | Classical RNNs; some output squashing |
| **ReLU** | `max(0, x)` | Default hidden activation for many CNNs/MLPs |
| **GELU** | Smooth gated activation | Common in Transformers |
| **Softmax** | Positive values summing to 1 | Multiclass probabilities / attention weights |

Why nonlinearity matters: without activations, stacked linear layers collapse into one linear transformation.

Failure modes:
- **Saturation:** sigmoid/tanh gradients approach zero for large `|x|`, slowing learning in deep stacks.
- **Dying ReLU:** a unit can get stuck in the negative region and output zero forever. Lower the LR, check initialization, or use Leaky ReLU/GELU.
- **Output mismatch:** regression usually ends in a linear output with MSE/Huber; classification uses logits with cross-entropy. Do not apply softmax before a loss that already expects logits.

## Weight Initialization

**Do not initialize all weights to zero.** Symmetric units receive identical gradients and remain identical, so the network never learns diverse features. Random initialization breaks symmetry; biases can safely start at zero.

| Scheme | Designed for | Variance intuition |
|---|---|---|
| **Xavier / Glorot** | Tanh/sigmoid-like activations | Balances fan-in and fan-out: roughly `2 / (fan_in + fan_out)` |
| **He / Kaiming** | ReLU-family activations | Accounts for inactive units: roughly `2 / fan_in` |

Good initialization keeps activation and gradient scales roughly stable across depth. If activations explode or vanish layer by layer, inspect per-layer means/stds before changing the architecture.

## Normalization

As activations flow through many layers, their scale can drift, making optimization sensitive and slow. Normalization rescales activations using statistics over some set of values, keeping them in a well-behaved range so training is faster and less fragile.

| Method | Normalizes over | Batch-dependent? | Common use |
|---|---|---|---|
| **Batch Normalization** | Batch and spatial positions, per channel | Yes | CNNs with reasonably large batches |
| **Layer Normalization** | Features within each token/example | No | Transformers, RNNs |

Normalization keeps activation scales controlled, makes optimization better conditioned, reduces initialization sensitivity, and often permits a higher LR; batch-dependent statistics also add some regularization.

**Critical interview detail:** BatchNorm behaves differently in training and evaluation. Training uses current-batch statistics and updates running estimates; evaluation uses those running estimates. Forgetting `model.eval()` can cause unstable validation metrics, especially with small batches.

## Dropout Weight Decay and Early Stopping

Neural networks have enough parameters to memorize training examples, so regularization makes training harder in ways that encourage patterns which generalize. Dropout disables activations, weight decay discourages large weights, and early stopping quits before memorization dominates.

| Technique | Mechanism | Practical notes |
|---|---|---|
| **Dropout** | Randomly zero activations with probability `p` during training | Reduces co-adaptation. Disable at inference. PyTorch uses inverted dropout, scaling during training so eval needs no change |
| **Weight decay** | Shrink weights toward zero each update | Interacts with LR and schedule. Prefer decoupled AdamW over naive L2 inside Adam for Transformers |
| **Early stopping** | Stop when validation metric stops improving; restore best checkpoint | Use patience, not a single noisy epoch. Keep the best weights, not the last |
| **Data augmentation** | Label-preserving transforms create new training variation | Often the most effective regularizer when designed carefully |

If training loss is much lower than validation loss, add regularization or data. If both are poor, regularization is not the first fix—the model is underfitting or the optimization/data pipeline is wrong.

## Convolutional Neural Networks

For images, connecting every pixel to every neuron wastes parameters and ignores that nearby pixels form meaningful patterns. A CNN reuses a small detector across the input, so it can recognize the same edge or texture wherever it appears.

A **convolution** slides a small kernel over the input, sharing weights across positions. This gives local connectivity, parameter efficiency, and **translation equivariance**: shifting the input shifts the feature map.

For input `H × W`, kernel `K`, padding `P`, stride `S`:

`output size = floor((H + 2P − K) / S) + 1`

Example: a `3×3` convolution with padding 1 and stride 1 preserves a `32×32` spatial size. With `Cin = 3` and `Cout = 64`, parameters are `3 × 3 × 3 × 64 + 64 = 1,792` (weights plus bias).

| Concept | Why it matters |
|---|---|
| **Channels** | Each output channel is a learned detector; depth adds representational power |
| **Stride / pooling** | Downsample, reduce compute, and enlarge the effective receptive field |
| **Receptive field** | The input region affecting one activation; must be large enough for the pattern |
| **Residual connections** | Enable much deeper trainable networks |

CNNs build hierarchies: edges → textures → parts → objects. 1×1 convolutions mix channels cheaply, and global average pooling replaces large fully connected heads. CNNs remain strong vision baselines, though Vision Transformers are competitive when data and pretraining are available.

## RNNs LSTMs and GRUs

Recurrent networks were designed for ordered data such as text, audio, and time series. They process one step at a time while carrying a hidden state forward, which makes them useful for understanding sequence modeling—and for understanding why Transformers replaced them in many applications.

An **RNN** processes a sequence step by step:

`h_t = f(W_x x_t + W_h h_{t−1} + b)`

The same weights are reused at every step. Training uses **backpropagation through time (BPTT)**, which unrolls the recurrence and exposes two problems:
- **Vanishing gradients:** long-range dependencies are hard to learn.
- **Sequential compute:** step `t` depends on `t−1`, limiting parallelization.

| Model | Mechanism | Tradeoff |
|---|---|---|
| **Vanilla RNN** | Single recurrent state | Simple, but poor long-term memory |
| **LSTM** | Cell state plus input, forget, output gates | Better long-range memory; more parameters and compute |
| **GRU** | Update and reset gates, no separate cell state | Often similar performance to LSTM with fewer parameters |

## Embeddings

A raw ID such as `user_417` or `word_92` has no useful numeric meaning: ID 92 is not "greater than" ID 91 in any semantic sense. An embedding replaces each ID with a learned vector, so the model can place similar items near each other.

An **embedding table** is a trainable lookup matrix of shape `(num_embeddings, embedding_dim)`. An integer ID selects a row; the vectors are learned by backpropagation like any other parameter.
- **What geometry means:** similarity reflects the training objective, not universal semantic truth. Cosine similarity and dot product are common comparisons; normalize vectors when cosine is intended.
- **Dimension:** larger is not automatically better. It increases capacity and memory; validate it like any hyperparameter.
- **Practical issues:** reserve a padding index, handle out-of-vocabulary items (unknown token, hashing, or subword units), and keep ID-to-row mapping consistent between training and serving.
- **Token vs contextual embeddings:** a token embedding is the same at every position; a Transformer's output embedding depends on the whole context. This is why "bank" can differ across sentences in contextual models.
- **Positional information:** attention alone does not know order, so Transformers add or apply positional information (learned, sinusoidal, or rotary).

## Encoders and Decoders

Transformer models come in three broad wiring patterns, and the difference is what each position is allowed to look at. Encoder-only models read the whole input, decoder-only models generate left to right, and encoder-decoder models read one sequence before generating another—so the choice follows the task.

| Architecture | Attention pattern | Typical strengths | Examples of use |
|---|---|---|---|
| **Encoder-only** | Bidirectional self-attention over the input | Representations, classification, retrieval | BERT-style models |
| **Decoder-only** | Causal self-attention: each position sees only the past | Autoregressive generation, general-purpose prompting | GPT-style models |
| **Encoder-decoder** | Encoder reads input; decoder cross-attends to encoder outputs | Input-to-output sequence mapping | T5-style models, translation, summarization |

Key distinctions:
- A **causal mask** prevents a decoder from peeking at future tokens during training; without it, next-token prediction becomes trivial leakage.
- Encoder-decoder models separate understanding the source from generating the target; decoder-only models unify everything into one sequence.

## Attention Intuition

Attention lets each position pull information from other positions instead of relying on one fixed summary of the input. For each token, the model weighs the relevance of other tokens and averages their information—so in "the cat sat on the mat because it was soft," "it" can draw heavily on "mat."

Attention and the Transformer block below are the canonical mechanics reference for this library; [LLM Fundamentals](ai-llm-fundamentals.md) keeps only a decoder-specific recap and adds tokenization, training, decoding, and evaluation.

Attention computes a weighted average of value vectors, where weights depend on query-key similarity:

`Attention(Q, K, V) = softmax(QKᵀ / √d_k) V`

- **Query:** what this position is looking for.
- **Key:** what each position offers for matching.
- **Value:** the information passed along if attended to.
- **Scaling by `√d_k`:** dot products grow with dimension; scaling keeps softmax out of saturated regions with tiny gradients. The variance argument (dot-product variance grows with `d_k`, so `1/√d_k` restores unit variance) and a saturated-softmax numeric example are in [Mathematics, Probability & Statistics for ML](ai-math-foundations.md).

```python
# Conceptual scaled dot-product attention (PyTorch-style)
scores = Q @ K.transpose(-2, -1) / math.sqrt(d_k)  # (B, heads, T, T)
scores = scores.masked_fill(mask == 0, float("-inf"))
weights = scores.softmax(dim=-1)
out = weights @ V                                  # (B, heads, T, d_v)
```

Variants and masks:
- **Self-attention:** Q, K, V come from the same sequence.
- **Cross-attention:** queries come from one sequence; keys/values come from another (e.g., decoder attending to encoder outputs).
- **Multi-head attention:** run several smaller attention operations in parallel so different heads can specialize, then concatenate and project.
- **Padding mask:** ignore pad tokens. **Causal mask:** block future positions.

Baseline self-attention compares every token with every token, so compute and memory grow roughly quadratically with sequence length. That is why long-context efficiency is an active design concern.

## Transformers at a High Level

A Transformer is a stack of repeated blocks built around attention and small feed-forward networks, and it is the architecture behind most modern language models and many vision models. Unlike an RNN, it processes all positions in parallel and connects distant tokens directly, at the cost of memory that grows with sequence length.

```mermaid
flowchart LR
    A["Input tokens"] --> B["Token embeddings plus position"]
    B --> C["Multi-head attention"]
    C --> D["Residual and normalization"]
    D --> E["Position-wise feed-forward"]
    E --> F["Residual and normalization"]
    F --> G["Repeat N blocks"]
    G --> H["Task head"]
```

A Transformer block has two main sublayers:
1. **Multi-head attention** mixes information across positions.
2. **Position-wise feed-forward network** transforms each position independently, usually expanding then projecting back.

**Residual connections** preserve gradient flow and let layers learn refinements; **normalization** stabilizes scale. The original architecture used post-norm; many modern models use pre-norm for easier deep training.

Transformers parallelize across sequence positions and model long-range dependencies directly, at the cost of quadratic baseline attention, high memory/compute, and a need for substantial data or pretraining.

## Transfer Learning

Training a large model from scratch requires substantial data and compute. **Transfer learning** starts from a model that has already learned general patterns and adapts it to a narrower task—for example, adapting a general vision model to detect defects on a factory line.

Start from a pretrained backbone instead of random initialization, then adapt it to the target task.

| Strategy | What trains | When to use |
|---|---|---|
| **Feature extraction / linear probe** | Freeze backbone; train a small head | Very little labeled data, limited compute, or first baseline |
| **Partial fine-tuning** | Unfreeze top layers/blocks plus head | Moderate data or moderate domain shift |
| **Full fine-tuning** | Update all weights, usually with lower LR | Enough data/compute, or large domain mismatch |

Practical recipe:
1. Verify preprocessing matches pretraining (tokenization, image size/normalization, label mapping).
2. Train the head with the backbone frozen; establish a baseline.
3. Unfreeze gradually if validation improves; use a lower LR for pretrained layers than for the new head.
4. Watch **catastrophic forgetting**: aggressive fine-tuning can erase general pretrained behavior. Use smaller LR, fewer steps, or regularization toward pretrained weights.

## GPU Memory and Batch Size Basics

GPU memory is the finite workspace that holds model weights, gradients, optimizer state, and intermediate activations. If a batch does not fit, training fails even when the GPU is fast; that is why batch size, sequence length, and model size are memory decisions as much as accuracy decisions. For full training memory, parallelism, checkpointing, and measured throughput, see [Pretraining, Scaling & Distributed Training](ai-pretraining-distributed-training.md).

GPUs accelerate large parallel tensor operations. They help least when work is dominated by tiny operations, Python overhead, or host-to-device transfers.

What consumes training memory:
- **Parameters** and their **gradients**.
- **Optimizer states:** Adam-style `m` and `v` can be a substantial multiple of parameter memory.
- **Activations:** often the largest term for large batches/long sequences, because they are cached for backprop.

| Lever | Effect | Tradeoff |
|---|---|---|
| **Reduce batch size** | Lowers activation memory | Noisier gradients; may require LR/schedule adjustment |
| **Gradient accumulation** | Simulates a larger batch over several micro-batches | More steps/time; normalization statistics still see micro-batches |
| **Mixed precision (fp16/bf16)** | Less memory, often faster on supported hardware | Needs stable loss scaling/appropriate ops depending on format |
| **Gradient checkpointing** | Recompute activations in backward instead of storing all | Saves memory at extra compute cost |

**Batch-size effects:** larger batches improve hardware throughput up to a point and give lower-variance gradients, but are not automatically better for generalization. Very small batches make BatchNorm unreliable and can make training noisy. If you hit OOM, first confirm there is no graph retention or accidental logging of tensors, then apply the levers above.

## Vanishing and Exploding Gradients

Backpropagation sends a learning signal backward through every layer, and that signal is repeatedly multiplied by weight-dependent terms. In a deep network or unrolled RNN, those multiplications can shrink the signal until early layers barely learn, or amplify it until updates blow up.

Deep networks and unrolled RNNs multiply many Jacobian/weight terms. Repeated multiplication can shrink gradients toward zero or grow them until they overflow.

| Problem | Typical signs | Common fixes |
|---|---|---|
| **Vanishing** | Early layers learn very slowly; activations/gradients shrink with depth; RNN forgets long context | He/Xavier init, ReLU/GELU, normalization, residual connections, LSTM/GRU for sequences |
| **Exploding** | Loss spikes or becomes NaN/Inf; gradient norms huge; weights update destructively | Gradient clipping, lower LR, better init/normalization, check data and loss scaling |

**Gradient clipping** rescales or truncates gradients when their global norm exceeds a threshold; it is standard for RNNs and many Transformer recipes. It controls explosions but does not fix the underlying cause if labels or loss are wrong.

## Debugging Training

Training failures can come from data, labels, loss functions, tensor shapes, optimization, or hardware. Randomly changing hyperparameters wastes time and hides the real cause; a disciplined sequence isolates one variable at a time.

Follow a disciplined order instead of random hyperparameter search:
1. **Overfit one small batch first.** Take 8–32 examples and train until loss is near zero and predictions match labels. If the model cannot do this, suspect a model/loss/label/data bug or an optimization setup that is too weak—not a need for more data.
2. **Verify the data pipeline.** Decode a batch back to human-readable form; check shapes, dtypes, label alignment, class IDs, normalization, and that shuffling only happens where intended.
3. **Start simple.** Use a small model and a known-good recipe. Add capacity, augmentation, schedules, and mixed precision one at a time.
4. **Read the curves.**

| Curve pattern | Interpretation | Next action |
|---|---|---|
| Train and validation both high | Underfitting or broken training | Check labels/loss, increase capacity/train longer, reduce excessive regularization |
| Train low, validation high | Overfitting | More data/augmentation, regularization, early stopping |
| Both improve, validation later worsens | Overfitting after a good phase | Restore best checkpoint; tune stopping/regularization |
| Loss is noisy or diverges | LR/batch/data/numerical issue | Lower LR, check batch and gradient norms, inspect bad examples |
| Validation jumps between evaluations | Small/unstable validation set or mode bug | Verify `model.eval()`, enlarge validation, average across runs |

5. **Check gradients.** Log global and per-layer gradient norms. All-zero gradients suggest a detached graph, frozen layers, wrong loss, or dead units.
6. **Use framework checks.** Anomaly detection can locate the first op producing NaN/Inf. Verify `model.train()` vs `model.eval()`, gradient zeroing, correct device/dtype, and no accidental in-place operation on a needed activation.
7. **Gradient-check a tiny model conceptually.** Numerical gradient `(f(θ+ε) − f(θ−ε)) / (2ε)` should match autograd within a small relative error. Use a tiny network, double precision, and a small epsilon; this is a debugging tool, not something to run on full training.
8. **Change one thing at a time** and keep a reproducible config, seed, data version, and metric log.

## Common Interview Questions

1. **What does backpropagation actually compute?**
   - It applies the chain rule in reverse to compute gradients of a scalar loss with respect to parameters. The optimizer, not backprop, performs the update.
2. **SGD vs Adam?**
   - SGD uses one global step size and optional momentum; Adam adapts per-parameter steps using gradient moments and usually converges quickly with less tuning. AdamW decouples weight decay and is a common modern default.
3. **BatchNorm vs LayerNorm?**
   - BatchNorm normalizes per channel using batch statistics and has train/eval behavior; LayerNorm normalizes features per example, works with batch size 1, and is standard in Transformers.
4. **Why scale attention scores by `√d_k`?**
   - Large dot products push softmax into saturation, producing tiny gradients. Scaling keeps the distribution trainable as dimension grows.
5. **How do LSTMs/GRUs help RNNs?**
   - Gated additive cell/state paths preserve information and gradients over longer horizons, mitigating vanishing gradients; they do not remove sequential compute.
6. **What do you do before trusting a new training pipeline?**
   - Overfit one small batch, verify decoded inputs and labels, check loss/shape/device/mode, then scale up while monitoring train and validation curves.
7. **How would you reduce GPU memory without changing the model?**
   - Use gradient accumulation with smaller micro-batches, mixed precision, and gradient checkpointing; also shorten sequences and remove graph retention.
8. **When does transfer learning help most?**
    - When labeled target data is limited and a pretrained model has relevant structure. Start with a frozen probe, then unfreeze with a lower LR while watching forgetting and validation metrics.

## Quick Revision Checklist

- [ ] I can track `(B, C, H, W)` and `(B, T, D)` shapes through matmuls, broadcasting, and reshapes.
- [ ] I can explain forward pass, loss, backprop, and optimizer step as separate stages.
- [ ] I can compare SGD+momentum, Adam, and AdamW and explain why LR is the first knob to tune.
- [ ] I can justify He vs Xavier initialization and explain why zero initialization fails.
- [ ] I can contrast BatchNorm and LayerNorm, including train/eval behavior.
- [ ] I can describe LSTM/GRU gates and why attention/Transformers replaced many RNN systems.
- [ ] I can write scaled dot-product attention and explain Q, K, V, masks, multi-head attention, and `O(T²)` cost.
- [ ] I can list what consumes GPU memory and trade batch size, accumulation, precision, and checkpointing.
- [ ] I can diagnose vanishing/exploding gradients and use clipping, normalization, residuals, and initialization.
- [ ] I always overfit one small batch first, inspect decoded data, and read train/validation curves before tuning.
- [ ] I can explain the `1/√d_k` variance argument and derive the softmax-cross-entropy gradient as `p − y` ([Mathematics, Probability & Statistics for ML](ai-math-foundations.md)).
